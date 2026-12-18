/**
 * Normalisation used for grounding checks and change detection. Two wordings
 * that are equal after `normalizeWording` differ only in formatting.
 */

const QUOTES = /[\u2018\u2019\u201A\u201B\u2032\u0060\u00B4]/g;
const DQUOTES = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g;
const DASHES = /[\u2010-\u2015\u2212]/g;
const SPACES = /[\s\u00A0\u2000-\u200B\u202F\u205F\u3000]+/g;

/** Light normalisation: Unicode, quotes, dashes and whitespace. Case and punctuation preserved. */
export function cleanText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(QUOTES, "'")
    .replace(DQUOTES, '"')
    .replace(DASHES, "-")
    .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2")
    .replace(SPACES, " ")
    .trim();
}

/** Aggressive normalisation for equivalence: also case-folded, punctuation and spacing removed around symbols. */
export function normalizeWording(text: string): string {
  return cleanText(text)
    .toLocaleLowerCase("en")
    .replace(/["'`]/g, "")
    .replace(/\s*([,.;:!?()[\]{}<>=+×÷/&%-])\s*/g, "$1")
    .replace(/[.;:,!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(text: string): string[] {
  return normalizeWording(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

function jaccard(a: string[], b: string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter++;
  return inter / (sa.size + sb.size - inter);
}

function bigrams(text: string): Map<string, number> {
  const s = normalizeWording(text).replace(/\s+/g, " ");
  const out = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    out.set(g, (out.get(g) ?? 0) + 1);
  }
  return out;
}

function dice(a: string, b: string): number {
  const ga = bigrams(a);
  const gb = bigrams(b);
  let total = 0;
  let inter = 0;
  for (const [, n] of ga) total += n;
  for (const [g, n] of gb) {
    total += n;
    inter += Math.min(n, ga.get(g) ?? 0);
  }
  return total === 0 ? 1 : (2 * inter) / total;
}

/** Deterministic similarity in [0, 1]: mean of token Jaccard and character-bigram Dice. */
export function similarity(a: string, b: string): number {
  if (normalizeWording(a) === normalizeWording(b)) return 1;
  return Math.round(((jaccard(tokens(a), tokens(b)) + dice(a, b)) / 2) * 1000) / 1000;
}

/** Words present in one wording but not the other, for human-readable explanations. */
export function wordDiff(before: string, after: string): { added: string[]; removed: string[] } {
  const b = tokens(before);
  const a = tokens(after);
  const sb = new Set(b);
  const sa = new Set(a);
  return {
    added: [...new Set(a.filter((t) => !sb.has(t)))],
    removed: [...new Set(b.filter((t) => !sa.has(t)))],
  };
}

/** Compact searchable tokens for Firestore `array-contains` lookups. */
export function searchTokens(...texts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const tok of tokens(t)) if (tok.length >= 3 || /^\d+$/.test(tok)) out.add(tok);
  }
  return [...out].slice(0, 150);
}
