// Debug helper: node --import tsx scripts/dev/run-profile.mts <file.pdf> <profile> [layoutOptionsJson]
import { readFileSync } from "node:fs";
import { extractPages } from "../../packages/curriculum-engine/src/extract/text.ts";
import { runLayoutProfile } from "../../packages/curriculum-engine/src/extract/profiles.ts";
import type { LayoutProfile } from "../../packages/domain/src/curriculum.ts";

const out = (line: string) => process.stdout.write(`${line}\n`);
const [file, profile, opt] = process.argv.slice(2);
const pages = await extractPages("pdf", new Uint8Array(readFileSync(file!)));
const r = runLayoutProfile(profile as LayoutProfile, pages, opt ? JSON.parse(opt) : {});
out(JSON.stringify(r.document));
const strands = new Map<string, number>();
for (const o of r.objectives) strands.set(`${o.strand.code} | ${o.strand.title}`, (strands.get(`${o.strand.code} | ${o.strand.title}`) ?? 0) + 1);
out(`items ${r.objectives.length} unresolved ${r.unresolved.length} lowconf ${r.objectives.filter((o) => o.confidence < 0.6).length}`);
for (const [k, v] of strands) out(`   ${v} ${k}`);
if (process.env["SHOW"]) for (const o of r.objectives) out(`[${o.strand.code ?? o.strand.title?.slice(0, 20)}|${o.topic?.slice(0, 30)}] ${o.officialCode} (${o.confidence}) ${o.officialWording}`);
if (process.env["SHOW"]) for (const u of r.unresolved) out(`UNRES ${JSON.stringify(u)}`);
