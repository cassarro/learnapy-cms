import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractPages } from "./text.js";
import { runLayoutProfile } from "./profiles.js";

const fixture = (path: string) => new Uint8Array(readFileSync(new URL(`../../fixtures/${path}`, import.meta.url)));
const pagesOf = (path: string) => extractPages("text", fixture(path));

describe("numbered-outcomes-by-strand (Malta Mathematics)", () => {
  it("extracts official outcomes with codes, strand, competency and page references", async () => {
    const r = runLayoutProfile("numbered-outcomes-by-strand", await pagesOf("official/maths-y7-track-1.txt"));
    expect(r.document).toMatchObject({ subjectName: "MATHEMATICS", levelName: "Year 7", trackName: "Track 1" });
    expect(r.objectives.map((o) => o.officialCode)).toEqual(["1", "3", "4", "6", "10", "21", "22", "26", "33", "34", "35", "41", "42"]);
    const first = r.objectives[0]!;
    expect(first.officialWording).toBe("I can read and write whole numbers to 1000 in figures and words.");
    expect(first.strand).toEqual({ code: "Strand 1", title: "Number - The number system" });
    expect(first.competency).toBe("I understand the structure of the number system and the relationship between numbers.");
    expect(first.sourceRef.page).toBe(2);
    // Wrapped lines are joined; the running header "Page 1 of 7" never leaks into wording.
    expect(r.objectives.find((o) => o.officialCode === "4")!.officialWording).toBe(
      "I can compare and order whole numbers up to 1000 and include symbols such as <, > or =.",
    );
    expect(r.objectives.every((o) => !o.officialWording.includes("Page 1 of 7"))).toBe(true);
    expect(r.objectives.find((o) => o.officialCode === "41")!.topic).toBe("Assistive technology, mathematical resources and activities.");
  });

  it("flags garbled fractions with low confidence instead of guessing", async () => {
    const r = runLayoutProfile("numbered-outcomes-by-strand", await pagesOf("synthetic/maths-y7-track-1-v2.txt"));
    const garbled = r.objectives.find((o) => o.officialCode === "35")!;
    expect(garbled.confidence).toBeLessThan(0.6);
    expect(garbled.issues.join(" ")).toMatch(/math|garbled/i);
  });
});

describe("numbered-outcomes-by-section (Maltese)", () => {
  it("keeps Maltese wording verbatim under its section heading", async () => {
    const r = runLayoutProfile("numbered-outcomes-by-section", await pagesOf("official/maltese-y7-rotta-1.txt"));
    expect(r.document.trackName).toBe("ROTTA 1");
    expect(r.objectives.length).toBe(9);
    expect(r.objectives[0]!.strand.title).toBe("It-taħdit fil-ħajja ta' kuljum, it-tħaddim tal-grammatika u l-letteratura.");
    expect(r.objectives[0]!.officialWording).toMatch(/^Nitkellem ċar, ninstema' u ninftiehem tajjeb/);
    // A number on its own line is joined with the wording that follows.
    expect(r.objectives[1]!.officialCode).toBe("2");
    expect(r.objectives[1]!.officialWording).toMatch(/^Nieħu sehem f'taħdit/);
  });
});

describe("unit-numbered-outcomes (Science)", () => {
  it("reads unit codes, topics and outcomes and skips the key-words column", async () => {
    const r = runLayoutProfile("unit-numbered-outcomes", await pagesOf("official/science-y7-unit-7-1.txt"));
    expect(r.objectives).toHaveLength(12);
    expect(r.objectives.every((o) => o.strand.code === "SCI LOF 7.1")).toBe(true);
    expect(r.objectives[0]!.topic).toBe("Science & Society");
    expect(r.objectives[5]!.officialWording).toBe("I can apply the scientific method including making predictions, experimenting and analysing results.");
    expect(r.objectives.some((o) => /scientist, discovery|hazard symbol, flammable/.test(o.officialWording))).toBe(false);
  });

  it("can exclude units by code pattern", async () => {
    const r = runLayoutProfile("unit-numbered-outcomes", await pagesOf("official/science-y7-unit-7-1.txt"), { excludeUnitPattern: "7\\.1" });
    expect(r.objectives).toHaveLength(0);
  });
});
