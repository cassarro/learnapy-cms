/**
 * Uploads the full official PDFs from .local/official-documents/ (retrieved manually;
 * never committed) into the running emulators through the normal pipeline. New
 * versions of already-imported documents produce change sets for review in the Studio.
 */
import { existsSync } from "node:fs";
import { engineContext, importOfficialDocuments, LOCAL_DOCUMENTS_DIR } from "./seed/curriculum.js";
import { ensureEmulatorEnv, seedApp } from "./seed/seed.js";

ensureEmulatorEnv();
if (!existsSync(LOCAL_DOCUMENTS_DIR)) {
  process.stderr.write(`No local documents in ${LOCAL_DOCUMENTS_DIR}. See docs/CURRICULUM-ENGINE.md (Local import).\n`);
  process.exit(1);
}
const results = await importOfficialDocuments(engineContext(seedApp()), { preferLocalPdfs: true, requestPrefix: `local-${Date.now()}` });
for (const r of results) process.stdout.write(`${r.file.padEnd(48)} ${r.via.padEnd(8)} ${r.outcome}\n`);
process.stdout.write("Open Curriculum → Changes in the Studio to review the resulting change sets.\n");
process.exit(0);
