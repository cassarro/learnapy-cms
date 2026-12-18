import type { ExtractedObjective } from "@learnapy/domain";
import { tokens } from "../text/normalize.js";
import type { DocumentPage } from "./text.js";

const N = 4;
/** Share of an item's word 4-grams that must occur in the document. */
const ITEM_THRESHOLD = 0.9;
/** Share of items that may fail grounding before the whole run is rejected. */
export const MAX_UNGROUNDED_RATIO = 0.2;

function grams(words: string[]): string[] {
  if (words.length < N) return [words.join(" ")];
  const out: string[] = [];
  for (let i = 0; i <= words.length - N; i++) out.push(words.slice(i, i + N).join(" "));
  return out;
}

export interface GroundingResult {
  grounded: ExtractedObjective[];
  rejected: { item: ExtractedObjective; reason: string }[];
}

/**
 * Rejects extracted objectives whose wording, code or strand code does not occur in
 * the source text. Word n-grams make the check robust to line breaks, hyphenation and
 * running headers interleaved by PDF extraction, while still catching invented text.
 */
export function groundObjectives(items: ExtractedObjective[], pages: DocumentPage[]): GroundingResult {
  const docWords = tokens(pages.map((p) => p.text).join("\n"));
  const docGrams = new Set(grams(docWords));
  const docTokens = new Set(docWords);
  const grounded: ExtractedObjective[] = [];
  const rejected: GroundingResult["rejected"] = [];
  for (const item of items) {
    const g = grams(tokens(item.officialWording));
    const hit = g.filter((x) => docGrams.has(x)).length / Math.max(1, g.length);
    if (hit < ITEM_THRESHOLD) {
      rejected.push({ item, reason: `Wording not found in source (${Math.round(hit * 100)}% match)` });
      continue;
    }
    const codes = [item.officialCode, item.strand.code].filter((c): c is string => Boolean(c));
    const missing = codes.find((c) => tokens(c).some((t) => !docTokens.has(t)));
    if (missing) {
      rejected.push({ item, reason: `Code "${missing}" not found in source` });
      continue;
    }
    grounded.push(item);
  }
  return { grounded, rejected };
}
