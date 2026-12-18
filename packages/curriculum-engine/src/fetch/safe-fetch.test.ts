import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkUrl, type FetchError, isPublicAddress, safeFetch, type FetchPolicy } from "./safe-fetch.js";

describe("address and URL policy", () => {
  it("only treats public unicast addresses as public", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "::1", "fc00::1", "0.0.0.0", "::ffff:127.0.0.1"]) {
      expect(isPublicAddress(a), a).toBe(false);
    }
    expect(isPublicAddress("8.8.8.8")).toBe(true);
    expect(isPublicAddress("2a00:1450:4001:80b::200e")).toBe(true);
  });

  const policy = { allowedDomains: ["curriculum.gov.mt"], allowPrivateHosts: false };
  it("requires HTTPS, allow-listed hosts and no credentials", () => {
    expect(() => checkUrl("http://curriculum.gov.mt/x.pdf", policy)).toThrow(/HTTPS/);
    expect(() => checkUrl("https://evil.example/x.pdf", policy)).toThrow(/allowed domains/);
    expect(() => checkUrl("https://user:pw@curriculum.gov.mt/", policy)).toThrow(/Credentials/);
    expect(() => checkUrl("https://169.254.169.254/latest/meta-data", { allowedDomains: ["169.254.169.254"], allowPrivateHosts: false })).toThrow(/public/);
    expect(checkUrl("https://Curriculum.gov.mt/a.pdf", policy).hostname).toBe("curriculum.gov.mt");
  });

  it("refuses hostnames that resolve to private addresses at connect time", async () => {
    await expect(safeFetch("https://localhost:1/x", { allowedDomains: ["localhost"], allowPrivateHosts: false, maxBytes: 1000, timeoutMs: 2000 })).rejects.toMatchObject({ code: "PRIVATE_ADDRESS" });
  });
});

describe("safeFetch against a local server", () => {
  let server: http.Server;
  let base: string;
  let policy: FetchPolicy;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/doc.pdf") {
        if (req.headers["if-none-match"] === '"v1"') return void res.writeHead(304).end();
        return void res.writeHead(200, { "content-type": "application/pdf", etag: '"v1"' }).end("%PDF-1.7 tiny");
      }
      if (req.url === "/big") return void res.writeHead(200, { "content-type": "application/pdf" }).end(Buffer.alloc(5000));
      if (req.url === "/away") return void res.writeHead(302, { location: "https://evil.example/steal" }).end();
      if (req.url === "/hop") return void res.writeHead(301, { location: "/doc.pdf" }).end();
      if (req.url === "/slow") return void setTimeout(() => res.end("late"), 3000);
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    policy = { allowedDomains: ["127.0.0.1"], allowPrivateHosts: true, maxBytes: 1000, timeoutMs: 1000 };
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("downloads, follows same-host redirects and honours conditional requests", async () => {
    const res = await safeFetch(`${base}/hop`, policy);
    expect(res).toMatchObject({ status: 200, etag: '"v1"', contentType: "application/pdf" });
    expect(new TextDecoder().decode(res.bytes!)).toBe("%PDF-1.7 tiny");
    const again = await safeFetch(`${base}/doc.pdf`, policy, { etag: '"v1"' });
    expect(again.status).toBe(304);
    expect(again.bytes).toBeNull();
  });

  it("re-checks the allowlist on redirects", async () => {
    await expect(safeFetch(`${base}/away`, policy)).rejects.toMatchObject({ code: "DOMAIN_NOT_ALLOWED" });
  });

  it("enforces size and time limits and reports HTTP errors", async () => {
    await expect(safeFetch(`${base}/big`, policy)).rejects.toMatchObject({ code: "TOO_LARGE" });
    await expect(safeFetch(`${base}/slow`, policy)).rejects.toMatchObject({ code: "TIMEOUT" });
    const err = await safeFetch(`${base}/missing`, policy).catch((e: FetchError) => e);
    expect(err).toMatchObject({ code: "HTTP_ERROR", status: 404 });
  });
});
