// Regenerates the short official excerpts in packages/curriculum-engine/fixtures/official
// from locally downloaded PDFs in .local/official-documents (never committed).
// Usage: npx tsx --conditions=@learnapy/source scripts/dev/make-fixtures.mts
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { extractPages } from "../../packages/curriculum-engine/src/extract/text.ts";

const SRC = ".local/official-documents";
const OUT = "packages/curriculum-engine/fixtures/official";

const excerpts = [
  { file: "syllabus_maths_yr07_track_1_Sept-2025.pdf", out: "maths-y7-track-1.txt", pages: [1, 2] },
  { file: "syllabus_maths_yr07_track_2_Sept-2025.pdf", out: "maths-y7-track-2.txt", pages: [1, 2] },
  { file: "Programm-Rotta-1-Livell-7-7-sena.pdf", out: "maltese-y7-rotta-1.txt", pages: [1, 2] },
  { file: "syllabus_science_new_yr07.pdf", out: "science-y7-unit-7-1.txt", pages: [1, 7, 10] },
];

for (const e of excerpts) {
  const bytes = new Uint8Array(readFileSync(`${SRC}/${e.file}`));
  const pages = await extractPages("pdf", bytes);
  const text = pages
    .filter((p) => e.pages.includes(p.page))
    .map((p) => `=== PAGE ${p.page} ===\n${p.text}`)
    .join("\n");
  writeFileSync(`${OUT}/${e.out}`, `${text}\n`);
  process.stdout.write(`${e.out} ${createHash("sha256").update(bytes).digest("hex")}\n`);
}
