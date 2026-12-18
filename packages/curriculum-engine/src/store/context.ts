import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import type { Logger } from "@learnapy/server-core";
import type { StructuredInterpreter } from "../extract/interpreter.js";
import type { safeFetch } from "../fetch/safe-fetch.js";
import type { SnapshotStore } from "./snapshots.js";

export const C = {
  jurisdictions: "curriculumJurisdictions",
  frameworks: "curriculumFrameworks",
  subjects: "curriculumSubjects",
  stages: "curriculumStages",
  levels: "curriculumLevels",
  tracks: "curriculumTracks",
  curriculumWorkspaces: "curriculumWorkspaces",
  sources: "curriculumSources",
  syncRuns: "curriculumSyncRuns",
  documents: "curriculumDocuments",
  documentVersions: "curriculumDocumentVersions",
  extractionRuns: "curriculumExtractionRuns",
  objectives: "learningObjectives",
  revisions: "objectiveRevisions",
  versions: "curriculumVersions",
  changeSets: "curriculumChangeSets",
  reviewTasks: "curriculumReviewTasks",
  supplementary: "supplementaryObjectives",
  packages: "learningPackages",
  alignments: "contentAlignments",
  coverage: "coverageSnapshots",
  jobs: "curriculumJobs",
  events: "curriculumEvents",
  usage: "curriculumUsage",
  platformRoles: "platformRoles",
  workspaces: "workspaces",
} as const;

export interface EngineContext {
  db: Firestore;
  snapshots: SnapshotStore;
  interpreter: StructuredInterpreter;
  logger: Logger;
  now: () => Date;
  /** Local/test only: lets the fetcher reach the fixture server on loopback over HTTP. */
  allowPrivateHosts: boolean;
  dailyExtractionBudget: number;
  /** Override for tests; defaults to the safe HTTPS fetcher. */
  fetchImpl?: typeof safeFetch;
}

export const nowIso = (ctx: Pick<EngineContext, "now">) => ctx.now().toISOString();

export function hashId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 24);
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Firestore rejects `undefined`; strip it from objects before writing. */
export function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export async function chunkedWrites(db: Firestore, writes: ((b: FirebaseFirestore.WriteBatch) => void)[], size = 400): Promise<void> {
  for (let i = 0; i < writes.length; i += size) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + size)) w(batch);
    await batch.commit();
  }
}
