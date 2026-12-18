import { createHash } from "node:crypto";
import { parse as parseHtml } from "node-html-parser";
import type { ClassificationRule, DiscoveryConfig, DocumentClassification, DocumentFormat } from "@learnapy/domain";
import { cleanText } from "../text/normalize.js";

export interface DiscoveredDocument {
  url: string;
  title: string;
  section: string | null;
  discoveredFrom: string;
  format: DocumentFormat;
}

export interface DiscoveryResult {
  documents: DiscoveredDocument[];
  pagesFetched: number;
  errors: { url: string; code: string; message: string }[];
}

export type PageFetcher = (url: string) => Promise<{ url: string; html: string }>;

export function canonicalUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = "";
  u.hostname = u.hostname.toLowerCase();
  return u.toString();
}

export function documentIdForUrl(url: string): string {
  return `doc-${createHash("sha256").update(canonicalUrl(url)).digest("hex").slice(0, 20)}`;
}

const re = (p: string) => new RegExp(p, "i");

/** Anchors in document order, each with the nearest preceding heading as its section. */
export function extractLinks(html: string, baseUrl: string): { url: string; text: string; section: string | null }[] {
  const root = parseHtml(html, { blockTextElements: { script: false, style: false, noscript: false } });
  const out: { url: string; text: string; section: string | null }[] = [];
  let section: string | null = null;
  for (const el of root.querySelectorAll("h1, h2, h3, h4, h5, h6, a")) {
    if (el.tagName !== "A") {
      section = cleanText(el.textContent) || section;
      continue;
    }
    const href = el.getAttribute("href");
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) continue;
    try {
      out.push({ url: canonicalUrl(new URL(href, baseUrl).toString()), text: cleanText(el.textContent), section });
    } catch {
      // Malformed hrefs are ignored.
    }
  }
  return out;
}

/**
 * Breadth-first discovery over an HTML index, bounded by depth, document count and
 * the source's allowed domains. Fetching (and its SSRF policy) is injected.
 */
export async function discoverHtmlIndex(
  start: string,
  config: DiscoveryConfig,
  allowedDomains: string[],
  maxDocuments: number,
  fetchPage: PageFetcher,
): Promise<DiscoveryResult> {
  const allowed = new Set(allowedDomains.map((d) => d.toLowerCase()));
  const seenPages = new Set<string>();
  const docs = new Map<string, DiscoveredDocument>();
  const errors: DiscoveryResult["errors"] = [];
  let frontier = [canonicalUrl(start)];
  let pagesFetched = 0;
  for (let depth = 0; depth <= config.maxDepth && frontier.length; depth++) {
    const next: string[] = [];
    for (const pageUrl of frontier) {
      if (seenPages.has(pageUrl)) continue;
      seenPages.add(pageUrl);
      let page: { url: string; html: string };
      try {
        page = await fetchPage(pageUrl);
        pagesFetched++;
      } catch (err) {
        const e = err as { code?: string; message?: string };
        errors.push({ url: pageUrl, code: e.code ?? "FETCH_FAILED", message: e.message ?? String(err) });
        continue;
      }
      for (const link of extractLinks(page.html, page.url)) {
        if (!allowed.has(new URL(link.url).hostname)) continue;
        const rule = config.documentLinks.find((r) => re(r.match).test(link.url));
        if (rule) {
          if (!docs.has(link.url) && docs.size < maxDocuments) {
            docs.set(link.url, { url: link.url, title: link.text || decodeURIComponent(link.url.split("/").pop() ?? link.url), section: link.section, discoveredFrom: page.url, format: rule.format });
          }
          continue;
        }
        if (depth < config.maxDepth && config.followLinks.some((p) => re(p).test(link.url)) && !seenPages.has(link.url)) next.push(link.url);
      }
    }
    frontier = next;
  }
  return { documents: [...docs.values()], pagesFetched, errors };
}

export const UNRESOLVED_CLASSIFICATION: DocumentClassification = {
  curriculumWorkspaceId: null,
  levelId: null,
  trackId: null,
  academicYear: null,
  language: null,
  layoutProfile: null,
  layoutOptions: {},
  confidence: 0,
  unresolved: ["subject", "level", "track", "layoutProfile"],
};

/** First rule whose every pattern matches wins; nothing is ever guessed. */
export function classifyDocument(rules: ClassificationRule[], doc: Pick<DiscoveredDocument, "url" | "title" | "section">): DocumentClassification {
  const haystack = `${doc.url} ${doc.title} ${doc.section ?? ""}`;
  const rule = rules.find((r) => r.allOf.every((p) => re(p).test(haystack)));
  if (!rule) return UNRESOLVED_CLASSIFICATION;
  return { ...rule.target, confidence: 1, unresolved: [] };
}
