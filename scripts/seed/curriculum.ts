import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { App } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  approveChangeSet,
  C,
  classifyDocument,
  createPackage,
  drainJobs,
  enqueueCoverage,
  firebaseSnapshotStore,
  ingestUpload,
  layoutRulesInterpreter,
  loadRegistry,
  setPackageAlignments,
  setPackageStatus,
  sha256Hex,
  type EngineContext,
  type OrgScope,
} from "@learnapy/curriculum-engine";
import { classificationRuleSchema, type ClassificationTarget, type PackageKind, type PackageStatus } from "@learnapy/domain";
import { createLogger } from "@learnapy/server-core";
import { SEED_CURRICULUM_LINKS, SEED_PROJECT_ID, SEED_WORKSPACES } from "./data.js";

const ENGINE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../packages/curriculum-engine");
const REGISTRY_DIR = path.join(ENGINE_DIR, "registry");
export const LOCAL_DOCUMENTS_DIR = path.resolve(ENGINE_DIR, "../../.local/official-documents");

const CURRICULUM_ADMIN = "seed-curriculum-admin";
const CURRICULUM_REVIEWER = "seed-curriculum-reviewer";

interface DocumentEntry {
  file: string;
  fixture?: string;
  officialUrl: string;
  title: string;
}

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

export function engineContext(app: App): EngineContext {
  return {
    db: getFirestore(app),
    snapshots: firebaseSnapshotStore(app, `${SEED_PROJECT_ID}.appspot.com`),
    interpreter: layoutRulesInterpreter(),
    logger: createLogger({ service: "seed", version: "dev", level: "warn" }),
    now: () => new Date(),
    allowPrivateHosts: false,
    dailyExtractionBudget: 1000,
  };
}

/**
 * Runs due jobs until the queue is idle. A content-worker may be running against the
 * same emulators and hold a job's lease, so wait for its jobs to finish as well.
 */
export async function settle(ctx: EngineContext, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await drainJobs(ctx);
    const busy = await ctx.db.collection(C.jobs).where("status", "in", ["queued", "running"]).get();
    const now = new Date().toISOString();
    if (!busy.docs.some((d) => d.data()["status"] === "running" || d.data()["runAfter"] <= now)) return;
    if (Date.now() > deadline) throw new Error("Curriculum jobs did not settle in time");
    await new Promise((r) => setTimeout(r, 300));
  }
}

export interface ImportResult {
  file: string;
  outcome: string;
  via: "pdf" | "excerpt";
}

/**
 * Uploads Malta Year 7 documents through the real pipeline (upload → extraction →
 * change set). Full PDFs come from `.local/official-documents/` when present (they are
 * never committed); otherwise the committed verbatim excerpts are used.
 */
export async function importOfficialDocuments(ctx: EngineContext, opts: { preferLocalPdfs: boolean; requestPrefix: string }): Promise<ImportResult[]> {
  const manifest = readJson(path.join(REGISTRY_DIR, "mt-documents.json")) as { sourceId: string; documents: DocumentEntry[] };
  const source = (await ctx.db.collection(C.sources).doc(manifest.sourceId).get()).data();
  if (!source) throw new Error(`Source ${manifest.sourceId} is not loaded`);
  const rules = (source.discovery?.classificationRules ?? []).map((r: unknown) => classificationRuleSchema.parse(r));
  const results: ImportResult[] = [];
  for (const d of manifest.documents) {
    const local = path.join(LOCAL_DOCUMENTS_DIR, d.file);
    let bytes: Uint8Array;
    let contentType: string;
    let via: ImportResult["via"];
    if (opts.preferLocalPdfs && existsSync(local)) {
      bytes = new Uint8Array(readFileSync(local));
      contentType = "application/pdf";
      via = "pdf";
    } else if (d.fixture) {
      bytes = new Uint8Array(readFileSync(path.join(ENGINE_DIR, "fixtures/official", d.fixture)));
      contentType = "text/plain";
      via = "excerpt";
    } else {
      continue;
    }
    const cls = classifyDocument(rules, { url: d.officialUrl, title: d.title, section: null });
    if (cls.unresolved.length) throw new Error(`No classification rule matches ${d.officialUrl}`);
    const { confidence: _c, unresolved: _u, ...target } = cls;
    const out = await ingestUpload(ctx, {
      sourceId: manifest.sourceId,
      url: d.officialUrl,
      title: d.title,
      bytes,
      contentType,
      classification: target as ClassificationTarget,
      uploadedBy: CURRICULUM_ADMIN,
      requestId: `${opts.requestPrefix}-${sha256Hex(bytes).slice(0, 16)}`,
    });
    results.push({ file: via === "pdf" ? d.file : d.fixture!, outcome: out.outcome, via });
  }
  await settle(ctx);
  return results;
}

/** Approves pending first imports that a reviewer could approve without per-change decisions. */
async function approveCleanInitialImports(ctx: EngineContext, curriculumWorkspacePrefix: string): Promise<{ approved: string[]; left: string[] }> {
  const pending = await ctx.db.collection(C.changeSets).where("status", "==", "pending_review").get();
  const approved: string[] = [];
  const left: string[] = [];
  for (const s of pending.docs) {
    const set = s.data();
    if (!String(set.curriculumWorkspaceId).startsWith(curriculumWorkspacePrefix)) continue;
    if (set.baseVersionId || (set.summary?.unresolved ?? 0) > 0) {
      left.push(s.id);
      continue;
    }
    await approveChangeSet(ctx, s.id, CURRICULUM_REVIEWER, { reason: "Seed: initial import reviewed locally" });
    approved.push(s.id);
  }
  await settle(ctx);
  return { approved, left };
}

const DEMO_BANNER = "SYNTHETIC DEMO COPY - NOT AN OFFICIAL DOCUMENT";

async function seedDemoChangeReview(ctx: EngineContext): Promise<void> {
  const upload = (file: string, dir: string, label: string) =>
    ingestUpload(ctx, {
      sourceId: "demo-synthetic-uploads",
      url: "https://fixtures.learnapy.test/demo-maths-level-1.txt",
      title: `Synthetic demo document (${label}) — not official`,
      bytes: new TextEncoder().encode(readFileSync(path.join(ENGINE_DIR, "fixtures", dir, file), "utf8").replace("=== PAGE 1 ===\n", `=== PAGE 1 ===\n${DEMO_BANNER}\n`)),
      contentType: "text/plain",
      classification: { curriculumWorkspaceId: "demo-fw--mathematics--stage", levelId: "demo-fw--level-1", trackId: "demo-fw--track-1", academicYear: null, language: "en", layoutProfile: "numbered-outcomes-by-strand", layoutOptions: {} },
      uploadedBy: CURRICULUM_ADMIN,
      requestId: `seed-demo-${label}`,
    });
  const existing = await ctx.db.collection(C.versions).where("curriculumWorkspaceId", "==", "demo-fw--mathematics--stage").limit(1).get();
  if (!existing.empty) return;
  await upload("maths-y7-track-1.txt", "official", "v1");
  await settle(ctx);
  await approveCleanInitialImports(ctx, "demo-fw--");
  await upload("maths-y7-track-1-v2.txt", "synthetic", "v2");
  await settle(ctx);
}

const PACKAGES: { title: string; kind: PackageKind; status: PackageStatus; align: [number, "full" | "partial"][] }[] = [
  { title: "Whole numbers: lesson (synthetic)", kind: "lesson", status: "published", align: [[0, "full"], [1, "full"]] },
  { title: "Whole numbers: practice set (synthetic)", kind: "practice", status: "approved", align: [[0, "full"], [2, "partial"]] },
  { title: "Whole numbers: quick check (synthetic)", kind: "assessment", status: "approved", align: [[0, "full"]] },
  { title: "Rounding: draft lesson (synthetic)", kind: "lesson", status: "draft", align: [[3, "full"]] },
];

async function seedSyntheticPackages(ctx: EngineContext): Promise<void> {
  const ws = SEED_WORKSPACES.find((w) => w.id === "ws-primary-maths")!;
  const scope: OrgScope = { organisationId: ws.organisationId, workspaceId: ws.id, curriculumWorkspaceIds: SEED_CURRICULUM_LINKS[ws.id] ?? [] };
  const existing = await ctx.db.collection(C.packages).where("workspaceId", "==", ws.id).limit(1).get();
  if (!existing.empty) return;
  const objectives = (
    await ctx.db
      .collection(C.objectives)
      .where("curriculumWorkspaceId", "==", "mt-lof--mathematics--years-7-8")
      .where("trackId", "==", "mt-lof--track-1")
      .where("status", "==", "active")
      .get()
  ).docs.sort((a, b) => (a.data().order ?? 0) - (b.data().order ?? 0));
  if (objectives.length < 4) return;
  for (const p of PACKAGES) {
    const pkg = await createPackage(ctx, scope, { title: p.title, kind: p.kind, curriculumWorkspaceId: "mt-lof--mathematics--years-7-8", levelId: "mt-lof--year-7", trackId: "mt-lof--track-1" }, "seed-creator");
    await setPackageAlignments(ctx, scope, pkg.id, p.align.map(([i, strength]) => ({ objectiveId: objectives[i]!.id, strength })));
    if (p.status !== "draft") await setPackageStatus(ctx, scope, pkg.id, p.status);
  }
}

export interface CurriculumSeedSummary {
  imported: ImportResult[];
  approved: string[];
  leftForReview: string[];
}

export async function seedCurriculum(app: App, opts: { preferLocalPdfs: boolean }): Promise<CurriculumSeedSummary> {
  const ctx = engineContext(app);
  await loadRegistry(ctx, readJson(path.join(REGISTRY_DIR, "mt-curriculum-gov-mt.json")));
  await loadRegistry(ctx, readJson(path.join(REGISTRY_DIR, "demo-synthetic.json")));

  const imported = await importOfficialDocuments(ctx, { preferLocalPdfs: opts.preferLocalPdfs, requestPrefix: "seed" });
  const { approved, left } = await approveCleanInitialImports(ctx, "mt-lof--");

  for (const [workspaceId, ids] of Object.entries(SEED_CURRICULUM_LINKS)) {
    await ctx.db.collection(C.workspaces).doc(workspaceId).update({ curriculumWorkspaceIds: ids });
    for (const cw of ids) await enqueueCoverage(ctx, [workspaceId], cw, "seed");
  }
  await seedSyntheticPackages(ctx);
  await seedDemoChangeReview(ctx);
  await settle(ctx);
  return { imported, approved, leftForReview: left };
}
