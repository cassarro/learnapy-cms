import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { discoveryConfigSchema } from "@learnapy/domain";
import { registryFileSchema } from "../registry/load.js";
import { classifyDocument, discoverHtmlIndex, documentIdForUrl, extractLinks } from "./html-index.js";

const registry = registryFileSchema.parse(JSON.parse(readFileSync(new URL("../../registry/mt-curriculum-gov-mt.json", import.meta.url), "utf8")));
const malta = registry.sources[0]!;

describe("extractLinks", () => {
  it("resolves links and records the nearest heading as section", () => {
    const links = extractLinks(`<h2>Maths</h2><a href="/a.pdf#x">Track 1</a><h2>Maltese</h2><a href="https://malti.skola.edu.mt/b.pdf">Rotta 1</a><a href="mailto:x@y">mail</a>`, "https://curriculum.gov.mt/page/");
    expect(links).toEqual([
      { url: "https://curriculum.gov.mt/a.pdf", text: "Track 1", section: "Maths" },
      { url: "https://malti.skola.edu.mt/b.pdf", text: "Rotta 1", section: "Maltese" },
    ]);
  });
});

describe("Malta registry classification", () => {
  const classify = (url: string) => classifyDocument(malta.discovery.classificationRules, { url, title: "", section: null });

  it("maps every Year 7 document to its curriculum scope and profile", () => {
    expect(classify("https://curriculum.gov.mt/wp-content/uploads/2025/07/syllabus_maths_yr07_track_2_Sept-2025.pdf")).toMatchObject({
      curriculumWorkspaceId: "mt-lof--mathematics--years-7-8",
      levelId: "mt-lof--year-7",
      trackId: "mt-lof--track-2",
      layoutProfile: "numbered-outcomes-by-strand",
      unresolved: [],
    });
    expect(classify("http://malti.skola.edu.mt/wp-content/uploads/2018/05/Programm-Rotta-3-Livell-7-7-sena.pdf")).toMatchObject({ trackId: "mt-lof--track-3", language: "mt" });
    expect(classify("https://curriculum.gov.mt/wp-content/uploads/2025/06/syllabus_science_new_yr07_CCP.pdf")).toMatchObject({ trackId: "mt-lof--ccp" });
    expect(classify("https://curriculum.gov.mt/wp-content/uploads/2025/06/syllabus_science_new_yr07.pdf")).toMatchObject({ trackId: null, layoutOptions: { excludeUnitPattern: "CCP" } });
  });

  it("leaves unknown documents unresolved instead of guessing", () => {
    expect(classify("https://curriculum.gov.mt/wp-content/uploads/2025/07/syllabus_art_yr07.pdf")).toMatchObject({ curriculumWorkspaceId: null, unresolved: ["subject", "level", "track", "layoutProfile"] });
  });

  it("records that automated access is not permitted", () => {
    expect(malta.access.automated).toBe("not_permitted");
    expect(malta.licensing.reuse).toBe("unconfirmed");
  });
});

describe("discoverHtmlIndex", () => {
  const config = discoveryConfigSchema.parse({ maxDepth: 1, followLinks: ["/stage"], documentLinks: [{ match: "\\.pdf$", format: "pdf" }] });
  const pages: Record<string, string> = {
    "https://example.edu/": `<a href="/stage">Stage</a><a href="https://other.example/x.pdf">off-site</a><a href="/root.pdf">Root</a>`,
    "https://example.edu/stage": `<h3>Maths</h3><a href="/m.pdf">Maths</a><a href="/m.pdf">Maths again</a><a href="/deeper">deeper</a>`,
  };

  it("stays within allowed domains, depth and de-duplicates documents", async () => {
    const fetched: string[] = [];
    const out = await discoverHtmlIndex("https://example.edu/", config, ["example.edu"], 10, async (url) => {
      fetched.push(url);
      if (!pages[url]) throw Object.assign(new Error("404"), { code: "HTTP_ERROR" });
      return { url, html: pages[url]! };
    });
    expect(out.documents.map((d) => d.url)).toEqual(["https://example.edu/root.pdf", "https://example.edu/m.pdf"]);
    expect(out.documents[1]!.section).toBe("Maths");
    expect(fetched).toEqual(["https://example.edu/", "https://example.edu/stage"]);
  });

  it("derives stable document IDs from canonical URLs", () => {
    expect(documentIdForUrl("https://Example.edu/a.pdf#top")).toBe(documentIdForUrl("https://example.edu/a.pdf"));
  });
});
