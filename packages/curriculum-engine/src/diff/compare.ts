import type { ChangeSnapshot, ChangeType, ProgressPolicy, StrandRef } from "@learnapy/domain";
import { cleanText, normalizeWording, similarity, wordDiff } from "../text/normalize.js";

/** Current approved state of one objective in the scope being compared. */
export interface CurrentObjective {
  objectiveId: string;
  snapshot: ChangeSnapshot;
}

export interface ChangeDraft {
  type: ChangeType;
  objectiveId: string | null;
  before: ChangeSnapshot | null;
  after: ChangeSnapshot | null;
  similarity: number | null;
  explanation: string;
  progressPolicy: ProgressPolicy | null;
}

export const MODIFIED_THRESHOLD = 0.5;
export const FUZZY_THRESHOLD = 0.8;
export const CROSS_SCOPE_THRESHOLD = 0.9;
export const MIN_CONFIDENCE = 0.6;
export const MASS_REMOVAL_RATIO = 0.5;

const strandKey = (s: StrandRef) => s.code ?? (s.title ? normalizeWording(s.title) : "");
const identity = (s: ChangeSnapshot) => `${strandKey(s.strand)}#${s.officialCode ?? ""}`;
const norm = (s: ChangeSnapshot) => normalizeWording(s.officialWording);
const label = (s: ChangeSnapshot) => (s.officialCode ? `code ${s.officialCode}` : "outcome");
const strandName = (s: StrandRef) => s.code ?? s.title ?? "(no strand)";
const samePrereqs = (a: ChangeSnapshot, b: ChangeSnapshot) =>
  [...a.prerequisites].sort().join("|") === [...b.prerequisites].sort().join("|");

function describeWording(before: string, after: string): string {
  const d = wordDiff(before, after);
  const parts: string[] = [];
  if (d.added.length) parts.push(`added "${d.added.slice(0, 8).join(" ")}"`);
  if (d.removed.length) parts.push(`removed "${d.removed.slice(0, 8).join(" ")}"`);
  return parts.join("; ") || "punctuation or word order changed";
}

export function defaultProgressPolicy(type: ChangeType, sim: number | null): ProgressPolicy | null {
  switch (type) {
    case "unchanged":
    case "formatting_only":
    case "renumbered":
    case "moved":
    case "changed_prerequisite":
    case "changed_track":
    case "changed_level":
      return "retain";
    case "modified":
      return sim !== null && sim >= 0.85 ? "retain" : "retain_and_flag";
    case "removed":
      return "archive";
    case "new":
    case "unresolved":
      return null;
  }
}

function draft(type: ChangeType, before: CurrentObjective | null, after: ChangeSnapshot | null, sim: number | null, explanation: string): ChangeDraft {
  return {
    type,
    objectiveId: before?.objectiveId ?? null,
    before: before?.snapshot ?? null,
    after,
    similarity: sim,
    explanation,
    progressPolicy: defaultProgressPolicy(type, sim),
  };
}

/**
 * Deterministic comparison of a candidate document's outcomes with the current
 * approved revisions of the same scope (docs/CURRICULUM-ENGINE.md §8). Every
 * candidate and every current objective appears in exactly one change.
 */
export function compareScope(current: CurrentObjective[], candidates: ChangeSnapshot[]): ChangeDraft[] {
  const out: ChangeDraft[] = [];
  const freeOld = new Set(current.map((_, i) => i));
  const pairedNew = new Map<number, ChangeDraft>();
  const byIdentity = new Map<string, number[]>();
  current.forEach((c, i) => byIdentity.set(identity(c.snapshot), [...(byIdentity.get(identity(c.snapshot)) ?? []), i]));

  const pair = (ni: number, oi: number | null, d: ChangeDraft) => {
    if (oi !== null) freeOld.delete(oi);
    pairedNew.set(ni, d);
  };

  // 1. Same strand and code.
  candidates.forEach((cand, ni) => {
    const olds = (byIdentity.get(identity(cand)) ?? []).filter((i) => freeOld.has(i));
    if (olds.length !== 1 || !cand.officialCode) return;
    const oi = olds[0]!;
    const old = current[oi]!;
    const o = old.snapshot;
    if (norm(o) === norm(cand)) {
      if (!samePrereqs(o, cand)) {
        pair(ni, oi, draft("changed_prerequisite", old, cand, 1, `${label(cand)} kept; prerequisites changed from [${o.prerequisites.join(", ")}] to [${cand.prerequisites.join(", ")}]`));
      } else if (cleanText(o.officialWording) === cleanText(cand.officialWording) && (o.topic ?? "") === (cand.topic ?? "") && (o.strand.title ?? "") === (cand.strand.title ?? "")) {
        pair(ni, oi, draft("unchanged", old, cand, 1, `${label(cand)} unchanged`));
      } else {
        pair(ni, oi, draft("formatting_only", old, cand, 1, `${label(cand)} kept; only formatting, punctuation or headings changed`));
      }
      return;
    }
    const sim = similarity(o.officialWording, cand.officialWording);
    if (sim >= MODIFIED_THRESHOLD) {
      pair(ni, oi, draft("modified", old, cand, sim, `${label(cand)} kept; wording changed (similarity ${sim.toFixed(2)}): ${describeWording(o.officialWording, cand.officialWording)}`));
    }
  });

  // 2. Same wording under a different code or strand.
  candidates.forEach((cand, ni) => {
    if (pairedNew.has(ni)) return;
    const olds = [...freeOld].filter((i) => norm(current[i]!.snapshot) === norm(cand));
    if (olds.length === 0) return;
    if (olds.length > 1) {
      pair(ni, null, draft("unresolved", null, cand, 1, `Wording matches ${olds.length} current outcomes equally; a reviewer must choose`));
      return;
    }
    const oi = olds[0]!;
    const old = current[oi]!;
    if (strandKey(old.snapshot.strand) !== strandKey(cand.strand)) {
      pair(ni, oi, draft("moved", old, cand, 1, `Same wording moved from ${strandName(old.snapshot.strand)} to ${strandName(cand.strand)}${old.snapshot.officialCode !== cand.officialCode ? ` (code ${old.snapshot.officialCode ?? "—"} → ${cand.officialCode ?? "—"})` : ""}`));
    } else {
      pair(ni, oi, draft("renumbered", old, cand, 1, `Same wording renumbered from ${old.snapshot.officialCode ?? "—"} to ${cand.officialCode ?? "—"}`));
    }
  });

  // 3. Close wording under a different code (inserted outcomes shift numbering).
  candidates.forEach((cand, ni) => {
    if (pairedNew.has(ni)) return;
    const scored = [...freeOld]
      .map((i) => ({ i, sim: similarity(current[i]!.snapshot.officialWording, cand.officialWording) }))
      .filter((x) => x.sim >= FUZZY_THRESHOLD)
      .sort((a, b) => b.sim - a.sim);
    const best = scored[0];
    if (!best) return;
    if (scored[1] && best.sim - scored[1].sim < 0.02) {
      pair(ni, null, draft("unresolved", null, cand, best.sim, `Wording is equally close to ${scored.length} current outcomes; a reviewer must choose`));
      return;
    }
    const old = current[best.i]!;
    pair(ni, best.i, draft("modified", old, cand, best.sim, `Renumbered from ${old.snapshot.officialCode ?? "—"} to ${cand.officialCode ?? "—"} and wording changed (similarity ${best.sim.toFixed(2)}): ${describeWording(old.snapshot.officialWording, cand.officialWording)}`));
  });

  candidates.forEach((cand, ni) => {
    let d = pairedNew.get(ni) ?? draft("new", null, cand, null, `New ${label(cand)} in ${strandName(cand.strand)}`);
    if (cand.confidence !== null && cand.confidence < MIN_CONFIDENCE && d.type !== "unresolved") {
      d = { ...d, type: "unresolved", progressPolicy: null, explanation: `Low extraction confidence (${cand.confidence.toFixed(2)}); proposed as ${d.type}: ${d.explanation}` };
    }
    out.push(d);
  });

  const removed = [...freeOld].map((i) => current[i]!);
  const massRemoval = current.length >= 4 && removed.length / current.length > MASS_REMOVAL_RATIO;
  for (const old of removed) {
    out.push(
      massRemoval
        ? { ...draft("unresolved", old, null, null, `Would remove ${removed.length} of ${current.length} outcomes: possible extraction failure or wrong document`), progressPolicy: null }
        : draft("removed", old, null, null, `${label(old.snapshot)} in ${strandName(old.snapshot.strand)} no longer appears in the document`),
    );
  }
  return out;
}

export interface CrossScopeMatch {
  newIndex: number;
  removedIndex: number;
  similarity: number;
}

/**
 * Pairs outcomes that disappeared from one scope with outcomes that appeared in a
 * sibling scope of the same curriculum, so the objective keeps its stable ID and
 * is reported as `changed_track` or `changed_level` instead of removed + new.
 */
export function matchAcrossScopes(newItems: ChangeSnapshot[], removedItems: ChangeSnapshot[]): CrossScopeMatch[] {
  const matches: CrossScopeMatch[] = [];
  const usedRemoved = new Set<number>();
  newItems.forEach((n, ni) => {
    let best: CrossScopeMatch | null = null;
    removedItems.forEach((r, ri) => {
      if (usedRemoved.has(ri)) return;
      const sim = similarity(r.officialWording, n.officialWording);
      if (sim >= CROSS_SCOPE_THRESHOLD && (!best || sim > best.similarity)) best = { newIndex: ni, removedIndex: ri, similarity: sim };
    });
    if (best) {
      usedRemoved.add((best as CrossScopeMatch).removedIndex);
      matches.push(best);
    }
  });
  return matches;
}

export function summarise(changes: Pick<ChangeDraft, "type">[]): Record<string, number> {
  const s: Record<string, number> = {};
  for (const c of changes) s[c.type] = (s[c.type] ?? 0) + 1;
  return s;
}
