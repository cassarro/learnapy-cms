import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ChangeSnapshot } from "@learnapy/domain";
import { runLayoutProfile } from "../extract/profiles.js";
import { extractPages } from "../extract/text.js";
import { compareScope, matchAcrossScopes, summarise, type CurrentObjective } from "./compare.js";

const snap = (code: string, wording: string, extra: Partial<ChangeSnapshot> = {}): ChangeSnapshot => ({
  officialCode: code,
  strand: { code: "1", title: "Number" },
  topic: null,
  officialWording: wording,
  levelId: "y7",
  trackId: "t1",
  prerequisites: [],
  sourceRef: { documentId: "d", documentVersionId: "v", url: null, page: 1, section: null },
  revisionId: null,
  confidence: 0.95,
  ...extra,
});
const cur = (id: string, s: ChangeSnapshot): CurrentObjective => ({ objectiveId: id, snapshot: s });

async function fixtureSnapshots(path: string): Promise<ChangeSnapshot[]> {
  const pages = await extractPages("text", new Uint8Array(readFileSync(new URL(`../../fixtures/${path}`, import.meta.url))));
  return runLayoutProfile("numbered-outcomes-by-strand", pages).objectives.map((o) =>
    snap(o.officialCode!, o.officialWording, { strand: o.strand, topic: o.topic, confidence: o.confidence }),
  );
}

describe("compareScope", () => {
  it("treats an initial import as all new", () => {
    const out = compareScope([], [snap("1", "I can count."), snap("2", "I can add.")]);
    expect(out.map((c) => c.type)).toEqual(["new", "new"]);
  });

  it("reports an identical document as unchanged", () => {
    const s = [snap("1", "I can count."), snap("2", "I can add.")];
    const out = compareScope(s.map((x, i) => cur(`o${i}`, x)), s);
    expect(summarise(out)).toEqual({ unchanged: 2 });
  });

  it("classifies the synthetic Track 1 variant change by change", async () => {
    const base = await fixtureSnapshots("official/maths-y7-track-1.txt");
    const next = await fixtureSnapshots("synthetic/maths-y7-track-1-v2.txt");
    const out = compareScope(base.map((s) => cur(`lo-${s.officialCode}`, s)), next);
    const byCode = (code: string) => out.find((c) => c.after?.officialCode === code || (!c.after && c.before?.officialCode === code))!;
    expect(byCode("1").type).toBe("formatting_only");
    expect(byCode("3").type).toBe("modified");
    expect(byCode("3").explanation).toMatch(/added "10 000"|added "10"/);
    expect(byCode("3").progressPolicy).toBe("retain");
    expect(byCode("4").type).toBe("removed");
    expect(byCode("4").progressPolicy).toBe("archive");
    expect(byCode("7")).toMatchObject({ type: "renumbered", objectiveId: "lo-6" });
    expect(byCode("11").type).toBe("new");
    expect(byCode("35").type).toBe("unresolved");
    expect(byCode("35").explanation).toMatch(/Low extraction confidence/);
    expect(byCode("42").type).toBe("unchanged");
    // Every current objective and every candidate appears exactly once.
    expect(out.filter((c) => c.after).length).toBe(next.length);
    expect(new Set(out.filter((c) => c.objectiveId).map((c) => c.objectiveId)).size).toBe(out.filter((c) => c.objectiveId).length);
  });

  it("marks a strand change as moved and a prerequisite-only change as changed_prerequisite", () => {
    const out = compareScope(
      [cur("a", snap("5", "I can measure length.")), cur("b", snap("6", "I can read scales.", { prerequisites: ["5"] }))],
      [snap("5", "I can measure length.", { strand: { code: "3", title: "Measures" }, officialCode: "9" }), snap("6", "I can read scales.", { prerequisites: [] })],
    );
    expect(out[0]).toMatchObject({ type: "moved", objectiveId: "a" });
    expect(out[1]).toMatchObject({ type: "changed_prerequisite", objectiveId: "b" });
  });

  it("refuses to guess when a wording matches two current objectives", () => {
    const out = compareScope([cur("a", snap("1", "I can sort shapes.")), cur("b", snap("2", "I can sort shapes."))], [snap("9", "I can sort shapes.")]);
    expect(out[0]!.type).toBe("unresolved");
  });

  it("turns mass removals into unresolved changes (possible wrong document)", () => {
    const current = ["a", "b", "c", "d", "e"].map((id, i) => cur(id, snap(String(i + 1), `I can do task number ${id} well.`)));
    const out = compareScope(current, [snap("1", "I can do task number a well.")]);
    expect(out.filter((c) => c.type === "unresolved")).toHaveLength(4);
    expect(out.some((c) => c.type === "removed")).toBe(false);
  });
});

describe("matchAcrossScopes", () => {
  it("pairs an outcome that moved to another track", () => {
    const m = matchAcrossScopes([snap("3", "I can multiply by 10 and 100.")], [snap("8", "I can multiply by 10 and 100."), snap("9", "I can divide.")]);
    expect(m).toEqual([{ newIndex: 0, removedIndex: 0, similarity: 1 }]);
  });
});
