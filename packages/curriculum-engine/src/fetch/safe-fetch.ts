import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import ipaddr from "ipaddr.js";

export type FetchErrorCode =
  | "INVALID_URL"
  | "INSECURE_SCHEME"
  | "DOMAIN_NOT_ALLOWED"
  | "PRIVATE_ADDRESS"
  | "TOO_MANY_REDIRECTS"
  | "TOO_LARGE"
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "CONTENT_TYPE_NOT_ALLOWED"
  | "NETWORK";

export class FetchError extends Error {
  constructor(
    readonly code: FetchErrorCode,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "FetchError";
  }
}

export interface FetchPolicy {
  /** Exact hostnames (lower-case). Redirects to other hosts are refused. */
  allowedDomains: string[];
  maxBytes: number;
  timeoutMs: number;
  /** Local and test only: permits loopback/private addresses and plain HTTP (fixture server). */
  allowPrivateHosts: boolean;
  allowedContentTypes?: string[];
  userAgent?: string;
}

export interface FetchResult {
  status: number;
  url: string;
  contentType: string;
  etag: string | null;
  lastModified: string | null;
  /** Null for 304 Not Modified. */
  bytes: Uint8Array | null;
}

const MAX_REDIRECTS = 5;
export const USER_AGENT = "LearnapyCurriculumBot/1.0 (+https://learnapy.com; curriculum monitoring)";

export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  return ipaddr.process(address).range() === "unicast";
}

export function checkUrl(raw: string, policy: Pick<FetchPolicy, "allowedDomains" | "allowPrivateHosts">): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchError("INVALID_URL", `Invalid URL: ${raw}`);
  }
  if (url.username || url.password) throw new FetchError("INVALID_URL", "Credentials in URLs are not allowed");
  if (url.protocol !== "https:" && !(policy.allowPrivateHosts && url.protocol === "http:")) {
    throw new FetchError("INSECURE_SCHEME", `Only HTTPS is allowed (${url.protocol})`);
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!policy.allowedDomains.map((d) => d.toLowerCase()).includes(host)) {
    throw new FetchError("DOMAIN_NOT_ALLOWED", `Host ${host} is not in the source's allowed domains`);
  }
  if (net.isIP(host) && !policy.allowPrivateHosts && !isPublicAddress(host)) {
    throw new FetchError("PRIVATE_ADDRESS", `Address ${host} is not a public address`);
  }
  return url;
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/** DNS lookup that refuses private, loopback, link-local and metadata addresses at connect time (no rebinding window). */
function guardedLookup(allowPrivate: boolean) {
  return (hostname: string, options: dns.LookupOptions, cb: LookupCb) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err, "");
      const list = addresses as dns.LookupAddress[];
      if (!allowPrivate && list.some((a) => !isPublicAddress(a.address))) {
        return cb(Object.assign(new FetchError("PRIVATE_ADDRESS", `${hostname} resolves to a non-public address`), { code: "PRIVATE_ADDRESS" }) as never, "");
      }
      if (list.length === 0) return cb(Object.assign(new Error(`No addresses for ${hostname}`), { code: "ENOTFOUND" }), "");
      if (options.all) return cb(null, list);
      cb(null, list[0]!.address, list[0]!.family);
    });
  };
}

function requestOnce(url: URL, policy: FetchPolicy, headers: Record<string, string>): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Uint8Array | null }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      { method: "GET", headers, lookup: guardedLookup(policy.allowPrivateHosts) as never, timeout: policy.timeoutMs },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && status !== 304) {
          res.resume();
          return resolve({ status, headers: res.headers, body: null });
        }
        if (status === 304) {
          res.resume();
          return resolve({ status, headers: res.headers, body: null });
        }
        const declared = Number(res.headers["content-length"] ?? "0");
        if (declared > policy.maxBytes) {
          res.destroy();
          return reject(new FetchError("TOO_LARGE", `Document is ${declared} bytes (limit ${policy.maxBytes})`));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > policy.maxBytes) {
            res.destroy();
            reject(new FetchError("TOO_LARGE", `Document exceeds ${policy.maxBytes} bytes`));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status, headers: res.headers, body: new Uint8Array(Buffer.concat(chunks)) }));
        res.on("error", (e) => reject(new FetchError("NETWORK", e.message)));
      },
    );
    const deadline = setTimeout(() => req.destroy(new FetchError("TIMEOUT", `Timed out after ${policy.timeoutMs} ms`)), policy.timeoutMs);
    req.on("timeout", () => req.destroy(new FetchError("TIMEOUT", `Timed out after ${policy.timeoutMs} ms`)));
    req.on("error", (e) => {
      clearTimeout(deadline);
      reject(e instanceof FetchError ? e : (e as { code?: string }).code === "PRIVATE_ADDRESS" ? new FetchError("PRIVATE_ADDRESS", e.message) : new FetchError("NETWORK", e.message));
    });
    req.on("close", () => clearTimeout(deadline));
    req.end();
  });
}

/**
 * GET with SSRF protection: HTTPS only, host allowlist (re-checked on every redirect),
 * public addresses only (checked at connect time), size, time and content-type limits.
 */
export async function safeFetch(rawUrl: string, policy: FetchPolicy, conditional: { etag?: string | null; lastModified?: string | null } = {}): Promise<FetchResult> {
  let url = checkUrl(rawUrl, policy);
  const headers: Record<string, string> = { "user-agent": policy.userAgent ?? USER_AGENT, accept: "*/*" };
  if (conditional.etag) headers["if-none-match"] = conditional.etag;
  if (conditional.lastModified) headers["if-modified-since"] = conditional.lastModified;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await requestOnce(url, policy, headers);
    if (res.status >= 300 && res.status < 400 && res.status !== 304) {
      const loc = res.headers.location;
      if (!loc) throw new FetchError("HTTP_ERROR", `Redirect without location (${res.status})`, res.status);
      url = checkUrl(new URL(loc, url).toString(), policy);
      continue;
    }
    const contentType = String(res.headers["content-type"] ?? "application/octet-stream");
    const etag = (res.headers.etag as string | undefined) ?? null;
    const lastModified = (res.headers["last-modified"] as string | undefined) ?? null;
    if (res.status === 304) return { status: 304, url: url.toString(), contentType, etag: etag ?? conditional.etag ?? null, lastModified: lastModified ?? conditional.lastModified ?? null, bytes: null };
    if (res.status < 200 || res.status >= 300) throw new FetchError("HTTP_ERROR", `HTTP ${res.status} for ${url.toString()}`, res.status);
    if (policy.allowedContentTypes && !policy.allowedContentTypes.some((t) => contentType.toLowerCase().startsWith(t))) {
      throw new FetchError("CONTENT_TYPE_NOT_ALLOWED", `Content type ${contentType} is not allowed`);
    }
    return { status: res.status, url: url.toString(), contentType, etag, lastModified, bytes: res.body };
  }
  throw new FetchError("TOO_MANY_REDIRECTS", `More than ${MAX_REDIRECTS} redirects`);
}

/** Spaces requests to one source so a sync never exceeds its configured rate. */
export class RateLimiter {
  private next = 0;
  constructor(private readonly requestsPerMinute: number) {}
  async wait(): Promise<void> {
    const gap = 60_000 / Math.max(1, this.requestsPerMinute);
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + gap;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }
}
