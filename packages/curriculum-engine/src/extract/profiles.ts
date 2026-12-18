import type { ExtractedObjective, ExtractionResult, LayoutProfile, StrandRef } from "@learnapy/domain";
import { EXTRACTION_SCHEMA_VERSION } from "@learnapy/domain";
import { cleanText } from "../text/normalize.js";
import type { DocumentPage } from "./text.js";

/**
 * Generic layout profiles. Each recognises a document *shape*, not a country:
 * the source registry maps documents to profiles (docs/CURRICULUM-ENGINE.md §6.2).
 * Profiles never invent text; every wording is assembled from source lines.
 */

export interface LayoutOptions {
  /** unit-numbered-outcomes: only keep units whose code matches. */
  includeUnitPattern?: string | null;
  /** unit-numbered-outcomes: drop units whose code matches (e.g. a programme covered by another document). */
  excludeUnitPattern?: string | null;
}

interface Line {
  page: number;
  text: string;
  raw: string;
}

const PAGE_NUMBER = /^(?:page\s+)?\d{1,3}(?:\s+of\s+\d{1,3})?$/i;
const TERMINAL = /[.!?)\]*"']$/;
const MATH_ALNUM = /[\u{1D400}-\u{1D7FF}]/u;
const GARBLED_NUMERALS = /(?:^|[\s(])\d{1,2}\s+\d{1,2}(?=$|[\s,;=.)])/;

function headerKey(text: string): string {
  return text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
}

function hasPageNumber(text: string, page: number): boolean {
  return (text.match(/\d+/g) ?? []).some((n) => Math.abs(Number(n) - page) <= 2);
}

interface HeaderSets {
  exact: Set<string>;
  masked: Set<string>;
}

/**
 * Running headers/footers: edge lines repeated on most pages, either verbatim or
 * differing only in a page number. Repeated *content* (e.g. the same closing
 * outcome on every strand page) has numbers unrelated to the page and is kept.
 */
function runningHeaders(pages: DocumentPage[]): HeaderSets {
  const exact = new Map<string, number>();
  const masked = new Map<string, number>();
  for (const p of pages) {
    const lines = p.text.split("\n").map((l) => cleanText(l)).filter(Boolean);
    const edges = new Set([...lines.slice(0, 1), ...lines.slice(-1)]);
    for (const l of edges) {
      if (l.length < 15) continue;
      exact.set(l, (exact.get(l) ?? 0) + 1);
      if (hasPageNumber(l, p.page)) masked.set(headerKey(l), (masked.get(headerKey(l)) ?? 0) + 1);
    }
  }
  const threshold = Math.max(2, Math.ceil(pages.length * 0.5));
  const pick = (m: Map<string, number>) => new Set([...m].filter(([, n]) => n >= threshold).map(([k]) => k));
  return { exact: pick(exact), masked: pick(masked) };
}

function contentLines(pages: DocumentPage[]): Line[] {
  const headers = runningHeaders(pages);
  const out: Line[] = [];
  for (const p of pages) {
    const lines = p.text.split("\n");
    let first = true;
    for (const raw of lines) {
      const text = cleanText(raw);
      if (!text) continue;
      if (headers.exact.has(text) || (headers.masked.has(headerKey(text)) && hasPageNumber(text, p.page))) continue;
      if (first && /^\d{1,3}$/.test(text) && Number(text) <= pages.length + 2 && Math.abs(Number(text) - p.page) <= 2) {
        first = false;
        continue;
      }
      first = false;
      if (/^page\s+\d+/i.test(text)) continue;
      out.push({ page: p.page, text, raw });
    }
  }
  return out;
}

class ItemBuilder {
  items: ExtractedObjective[] = [];
  unresolved: ExtractionResult["unresolved"] = [];
  private cur: { code: string; parts: string[]; raw: string[]; page: number; strand: StrandRef; topic: string | null; competency: string | null; issues: string[]; cap: number } | null = null;
  private lastCodeByStrand = new Map<string, number>();

  start(code: string, text: string, raw: string, page: number, strand: StrandRef, topic: string | null, competency: string | null) {
    this.flush();
    const key = `${strand.code ?? ""}|${strand.title ?? ""}`;
    const n = Number(code);
    const prev = this.lastCodeByStrand.get(key);
    const issues: string[] = [];
    if (prev !== undefined && Number.isFinite(n) && n <= prev) issues.push(`Outcome number ${code} is not greater than the previous number ${prev} in this section`);
    if (Number.isFinite(n)) this.lastCodeByStrand.set(key, n);
    this.cur = { code, parts: text ? [text] : [], raw: [raw], page, strand, topic, competency, issues, cap: 1 };
  }

  get active(): boolean {
    return this.cur !== null;
  }

  get lastText(): string {
    return this.cur?.parts.at(-1) ?? "";
  }

  get hasText(): boolean {
    return (this.cur?.parts.length ?? 0) > 0;
  }

  flag(issue: string, maxConfidence: number) {
    if (!this.cur) return;
    this.cur.issues.push(issue);
    this.cur.cap = Math.min(this.cur.cap, maxConfidence);
  }

  append(text: string, raw: string) {
    if (!this.cur) return;
    this.cur.parts.push(text);
    this.cur.raw.push(raw);
  }

  flush() {
    const c = this.cur;
    this.cur = null;
    if (!c) return;
    const wording = c.parts.join(" ").replace(/\s+/g, " ").trim();
    if (wording.length === 0) {
      this.unresolved.push({ text: `Outcome ${c.code} has no wording`, reason: "Number without text", page: c.page });
      return;
    }
    const issues = [...c.issues];
    let confidence = Math.min(0.95, c.cap);
    if (c.raw.some((r) => MATH_ALNUM.test(r)) || GARBLED_NUMERALS.test(wording)) {
      issues.push("Possible garbled mathematical notation (fractions, powers) from PDF text extraction; check against the source");
      confidence = Math.min(confidence, 0.55);
    }
    if (wording.length < 15) {
      issues.push("Very short outcome text");
      confidence = Math.min(confidence, 0.5);
    }
    if (issues.some((i) => i.startsWith("Outcome number"))) confidence = Math.min(confidence, 0.6);
    if (/\b(and|or|of|the|to|with|for|in|a|an|u|ta'|tal-|fil-)$/i.test(wording)) {
      issues.push("Outcome text may be truncated (ends mid-sentence)");
      confidence = Math.min(confidence, 0.7);
    } else if (!TERMINAL.test(wording) && !/[\p{L}]$/u.test(wording)) confidence = Math.min(confidence, 0.85);
    this.items.push({
      strand: c.strand,
      topic: c.topic,
      officialCode: c.code,
      officialWording: wording,
      competency: c.competency ? c.competency.slice(0, 1000) : null,
      prerequisites: [],
      assessmentExpectations: null,
      sourceRef: { page: c.page, section: [c.strand.code, c.strand.title, c.topic].filter(Boolean).join(" · ").slice(0, 600) || null },
      confidence,
      issues: issues.slice(0, 10),
    });
  }
}

function startsLower(text: string): boolean {
  return /^[\p{Ll}]/u.test(text);
}

function startsUpper(text: string): boolean {
  return /^[\p{Lu}]/u.test(text);
}

function documentMeta(lines: Line[]): ExtractionResult["document"] {
  const firstPage = lines.filter((l) => l.page === lines[0]?.page).map((l) => l.text);
  const joined = firstPage.join(" ");
  const year = /\b(?:Year|Yr)\s*(\d{1,2})\b/i.exec(joined);
  const track = /\b(Track\s*\d|CCP|Rotta\s*\d)\b/i.exec(joined);
  const academic = /\b(20\d{2}\s*[-–/]\s*20\d{2}|(?:SEPT?|SEPTEMBER|MAY|JUNE)\s+20\d{2})\b/i.exec(joined);
  return {
    subjectName: firstPage[0]?.slice(0, 200) ?? null,
    levelName: year ? `Year ${year[1]}` : null,
    trackName: track?.[1] ? track[1].replace(/\s+/g, " ") : null,
    academicYear: academic?.[1] ?? null,
    language: null,
  };
}

// ---------------------------------------------------------------------------
// numbered-outcomes-by-strand
// ---------------------------------------------------------------------------

const STRAND = /^Strand\s+([A-Za-z0-9.]+)\s*$/i;
const LAO = /^Learning\s+Area\s+Outcome\s*:\s*(.*)$/i;
const FOCUS = /^Subject\s+Focus\s*:\s*(.*)$/i;
const NUMBERED_TEXT = /^(\d{1,3})\s+(\p{Lu}.*)$/u;

function byStrand(pages: DocumentPage[]): ExtractionResult {
  const lines = contentLines(pages);
  const b = new ItemBuilder();
  let strand: StrandRef | null = null;
  let lao: string[] | null = null;
  let competency: string | null = null;
  let topic: string | null = null;
  let lastWasHeading = false;
  const lastNumber = new Map<string, number>();

  for (const l of lines) {
    const s = STRAND.exec(l.text);
    if (s?.[1]) {
      b.flush();
      strand = { code: `Strand ${s[1]}`, title: null };
      competency = null;
      topic = null;
      lao = null;
      continue;
    }
    if (!strand) continue;
    const la = LAO.exec(l.text);
    if (la) {
      b.flush();
      lao = la[1] ? [la[1]] : [];
      continue;
    }
    const f = FOCUS.exec(l.text);
    if (f) {
      if (lao) competency = lao.join(" ");
      lao = null;
      strand = { ...strand, title: f[1]?.trim() || null };
      topic = null;
      continue;
    }
    if (lao) {
      lao.push(l.text);
      continue;
    }
    const n = NUMBERED_TEXT.exec(l.text);
    if (n?.[1] && n[2]) {
      const prevNumber = lastNumber.get(strand.code ?? "");
      if (b.active && prevNumber !== undefined && Number(n[1]) <= prevNumber) {
        b.append(l.text, l.raw);
        b.flag(`Unexpected number "${n[1]}" inside outcome text (kept as text)`, 0.6);
        continue;
      }
      lastNumber.set(strand.code ?? "", Number(n[1]));
      b.start(n[1], n[2], l.raw, l.page, strand, topic, competency);
      lastWasHeading = false;
      continue;
    }
    if (!b.active) {
      topic = lastWasHeading && topic ? `${topic} ${l.text}` : l.text;
      lastWasHeading = true;
      continue;
    }
    const prev = b.lastText;
    const continues = !TERMINAL.test(prev) || startsLower(l.text) || /^(I\s|E\.g\.|e\.g\.|eg\.|Hence|\d+(?![\p{L}\d])|[^\p{L}\d])/u.test(l.text);
    if (continues && !lastWasHeading) {
      b.append(l.text, l.raw);
    } else if (lastWasHeading && startsLower(l.text) && topic) {
      topic = `${topic} ${l.text}`;
    } else {
      b.flush();
      topic = l.text.replace(/\.$/, "");
      lastWasHeading = true;
    }
  }
  b.flush();
  return { schemaVersion: EXTRACTION_SCHEMA_VERSION, document: documentMeta(lines), objectives: b.items, unresolved: b.unresolved };
}

// ---------------------------------------------------------------------------
// numbered-outcomes-by-section
// ---------------------------------------------------------------------------

const NUMBER_ONLY = /^(\d{1,3})$/;
const NUMBER_AND_TEXT = /^(\d{1,3})\s+(\p{L}.*)$/u;

function bySection(pages: DocumentPage[]): ExtractionResult {
  const lines = contentLines(pages);
  const b = new ItemBuilder();
  let section: string | null = null;
  let headingParts: string[] | null = null;
  let headingPage = 0;
  let lastLinePage = 0;

  const nextNumberAfter = (i: number): number | null => {
    for (let j = i + 1; j < lines.length; j++) {
      const t = lines[j]!.text;
      const m = NUMBER_ONLY.exec(t) ?? NUMBER_AND_TEXT.exec(t);
      if (m?.[1]) return Number(m[1]);
    }
    return null;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const only = NUMBER_ONLY.exec(l.text);
    const withText = NUMBER_AND_TEXT.exec(l.text);
    const m = withText ?? only;
    if (m?.[1] && section !== null && (headingParts === null || headingParts.length > 0)) {
      if (headingParts) {
        section = headingParts.join(" ");
        headingParts = null;
      }
      b.start(m[1], withText?.[2] ?? "", l.raw, l.page, { code: null, title: section }, null, null);
      continue;
    }
    const isHeading =
      startsUpper(l.text) &&
      (!b.active || (b.hasText && (TERMINAL.test(b.lastText) || l.page !== lastLinePage))) &&
      nextNumberAfter(i) === 1 &&
      !NUMBER_ONLY.test(l.text);
    lastLinePage = l.page;
    if (isHeading || (headingParts !== null && !m)) {
      b.flush();
      if (headingParts !== null && headingPage !== l.page) headingParts = null;
      headingPage = l.page;
      headingParts = [...(headingParts ?? []), l.text];
      section = headingParts.join(" ");
      continue;
    }
    if (b.active) b.append(l.text, l.raw);
    else if (section !== null) b.unresolved.push({ text: l.text.slice(0, 2000), reason: "Text outside any numbered outcome", page: l.page });
  }
  b.flush();
  return { schemaVersion: EXTRACTION_SCHEMA_VERSION, document: documentMeta(lines), objectives: b.items, unresolved: b.unresolved };
}

// ---------------------------------------------------------------------------
// unit-numbered-outcomes
// ---------------------------------------------------------------------------

const UNIT_MARK = /^\[Unit\s+([0-9.]+)\]\s*(.*)$/i;
const UNIT_CODE = /Unit\s+Code\s*:\s*(.+)$/i;
const OUTCOMES_HEADER = /^LEARNING\s+OUTCOMES\b/;
const NON_OUTCOME_HEADERS = /^(UNIT OBJECTIVES|POINTS TO NOTE|COMMON MISCONCEPTIONS|RESOURCES|USEFUL DIGITAL RESOURCES|SUGGESTED PRACTICAL ACTIVITIES|Subject\s*:|Contents)\b/i;
const DOTTED_ITEM = /^(?:([^\d].*?)\s+)?(\d{1,3})\.\s+(\p{Lu}.*)$/u;
const SEPARATOR = /^-{5,}$/;

function byUnit(pages: DocumentPage[], options: LayoutOptions): ExtractionResult {
  const lines = contentLines(pages);
  const b = new ItemBuilder();
  const include = options.includeUnitPattern ? new RegExp(options.includeUnitPattern, "i") : null;
  const exclude = options.excludeUnitPattern ? new RegExp(options.excludeUnitPattern, "i") : null;

  // Unit codes announced on intro pages ("Unit Code: SCI LOF 7.1"), keyed by unit number.
  const codeByNumber = new Map<string, string>();
  for (let i = 0; i < lines.length; i++) {
    const c = UNIT_CODE.exec(lines[i]!.text);
    const value = (c?.[1]?.trim() || lines[i + 1]?.text) ?? "";
    const num = /(\d+\.\d+)\s*$/.exec(value);
    if (num?.[1] && !codeByNumber.has(num[1]) && !/CCP/i.test(value)) codeByNumber.set(num[1], value.trim());
  }

  const byPage = new Map<number, Line[]>();
  for (const l of lines) byPage.set(l.page, [...(byPage.get(l.page) ?? []), l]);

  let inOutcomes = false;
  let strand: StrandRef | null = null;
  for (const [, pageLines] of byPage) {
    let seenItemOnPage = false;
    let heading: string[] = [];
    let pageTitle: string | null = null;
    const sameCode = pageLines.map((l) => UNIT_CODE.exec(l.text)?.[1]?.trim()).find(Boolean) ?? null;
    for (const l of pageLines) {
      const unit = UNIT_MARK.exec(l.text);
      if (unit?.[1]) {
        b.flush();
        const code = codeByNumber.get(unit[1]) ?? `Unit ${unit[1]}`;
        strand = { code, title: unit[2]?.trim() || null };
        inOutcomes = false;
        continue;
      }
      if (NON_OUTCOME_HEADERS.test(l.text)) {
        b.flush();
        inOutcomes = false;
        continue;
      }
      if (OUTCOMES_HEADER.test(l.text)) {
        inOutcomes = true;
        if (!strand || (sameCode && strand.code !== sameCode)) {
          strand = sameCode ? { code: sameCode, title: null } : { code: null, title: pageTitle };
        }
        continue;
      }
      if (!inOutcomes) {
        if (/^[\p{Lu}\s&,–-]{8,}$/u.test(l.text) && !UNIT_CODE.test(l.text)) {
          pageTitle = l.text;
          strand = null;
        }
        continue;
      }
      if (UNIT_CODE.test(l.text) || /^Where appropriate, educators/i.test(l.text) || /^Unit\s+\d+\.\d+\s/i.test(l.text)) {
        b.flush();
        inOutcomes = false;
        continue;
      }
      const unitCode = strand?.code ?? "";
      const keep = (!include || include.test(unitCode)) && (!exclude || !exclude.test(unitCode));
      const item = DOTTED_ITEM.exec(l.text);
      if (item?.[2] && item[3]) {
        if (item[1]) heading.push(item[1]);
        const topic = heading.length ? heading.join(" ") : null;
        heading = [];
        if (keep && strand) b.start(item[2], item[3], l.raw, l.page, strand, topic, null);
        else b.flush();
        seenItemOnPage = true;
        continue;
      }
      if (/^\d{1,3}\.?$/.test(l.text) || SEPARATOR.test(l.text)) continue;
      if (!seenItemOnPage && (l.text.includes(",") || startsLower(l.text) || /^\d/.test(l.text))) continue;
      if (b.active && !TERMINAL.test(b.lastText)) {
        b.append(l.text, l.raw);
        continue;
      }
      // Lowercase lines after a finished outcome belong to the key-words column.
      if (startsLower(l.text)) continue;
      b.flush();
      heading.push(l.text);
    }
  }
  b.flush();
  return { schemaVersion: EXTRACTION_SCHEMA_VERSION, document: documentMeta(lines), objectives: b.items, unresolved: b.unresolved };
}

export function runLayoutProfile(profile: LayoutProfile, pages: DocumentPage[], options: LayoutOptions = {}): ExtractionResult {
  switch (profile) {
    case "numbered-outcomes-by-strand":
      return byStrand(pages);
    case "numbered-outcomes-by-section":
      return bySection(pages);
    case "unit-numbered-outcomes":
      return byUnit(pages, options);
  }
}
