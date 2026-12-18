import type { DocumentData, Transaction } from "firebase-admin/firestore";
import type { CurriculumJob, CurriculumJobType } from "@learnapy/domain";
import { C, clean, nowIso, type EngineContext } from "../store/context.js";

export const DEFAULT_MAX_ATTEMPTS = 5;
export const LEASE_MS = 5 * 60_000;
export const BACKOFF_BASE_MS = 30_000;

/** Thrown by a handler to postpone a job without consuming an attempt (e.g. budget exhausted). */
export class JobDeferred extends Error {
  constructor(
    readonly delayMs: number,
    reason: string,
  ) {
    super(reason);
    this.name = "JobDeferred";
  }
}

/** Thrown for failures that retrying cannot fix. */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}

export interface EnqueueOptions {
  runAfter?: Date;
  maxAttempts?: number;
  tx?: Transaction;
}

const safeKey = (key: string) => key.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 400);

/**
 * Idempotent enqueue: the idempotency key is the document ID, so enqueuing the same
 * work twice is a no-op. Returns the job ID.
 */
export async function enqueueJob(ctx: EngineContext, type: CurriculumJobType, key: string, payload: Record<string, unknown>, opts: EnqueueOptions = {}): Promise<string> {
  const id = safeKey(`${type}--${key}`);
  const ref = ctx.db.collection(C.jobs).doc(id);
  const doc: Omit<CurriculumJob, "id"> = {
    type,
    payload: clean(payload),
    status: "queued",
    attempts: 0,
    maxAttempts: opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    runAfter: (opts.runAfter ?? ctx.now()).toISOString(),
    leaseUntil: null,
    lastError: null,
    createdAt: nowIso(ctx),
    finishedAt: null,
  };
  if (opts.tx) {
    opts.tx.create(ref, doc);
    return id;
  }
  try {
    await ref.create(doc);
  } catch (err) {
    if ((err as { code?: number }).code !== 6) throw err; // ALREADY_EXISTS
  }
  return id;
}

export function toJob(id: string, d: DocumentData): CurriculumJob {
  return {
    id,
    type: d.type,
    payload: d.payload ?? {},
    status: d.status,
    attempts: d.attempts ?? 0,
    maxAttempts: d.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    runAfter: d.runAfter,
    leaseUntil: d.leaseUntil ?? null,
    lastError: d.lastError ?? null,
    createdAt: d.createdAt,
    finishedAt: d.finishedAt ?? null,
  };
}

/** Claims a job under a lease. Returns null if another worker holds it or it is not runnable. */
export async function claimJob(ctx: EngineContext, jobId: string): Promise<CurriculumJob | null> {
  const ref = ctx.db.collection(C.jobs).doc(jobId);
  return ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const job = toJob(snap.id, snap.data()!);
    const now = nowIso(ctx);
    const runnable =
      ((job.status === "queued" || job.status === "failed") && job.runAfter <= now) ||
      (job.status === "running" && job.leaseUntil !== null && job.leaseUntil <= now);
    if (!runnable) return null;
    const leaseUntil = new Date(ctx.now().getTime() + LEASE_MS).toISOString();
    tx.update(ref, { status: "running", attempts: job.attempts + 1, leaseUntil });
    return { ...job, status: "running", attempts: job.attempts + 1, leaseUntil };
  });
}

export async function completeJob(ctx: EngineContext, job: CurriculumJob, result: unknown): Promise<void> {
  await ctx.db
    .collection(C.jobs)
    .doc(job.id)
    .update(clean({ status: "succeeded", leaseUntil: null, finishedAt: nowIso(ctx), result: result ?? null, lastError: null }));
}

export async function failJob(ctx: EngineContext, job: CurriculumJob, err: unknown): Promise<"failed" | "dead" | "deferred"> {
  const ref = ctx.db.collection(C.jobs).doc(job.id);
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  if (err instanceof JobDeferred) {
    await ref.update({ status: "queued", attempts: job.attempts - 1, leaseUntil: null, lastError: message, runAfter: new Date(ctx.now().getTime() + err.delayMs).toISOString() });
    return "deferred";
  }
  const dead = err instanceof PermanentJobError || job.attempts >= job.maxAttempts;
  const runAfter = new Date(ctx.now().getTime() + BACKOFF_BASE_MS * 2 ** (job.attempts - 1)).toISOString();
  await ref.update({ status: dead ? "dead" : "failed", leaseUntil: null, lastError: message.slice(0, 2000), runAfter, finishedAt: dead ? nowIso(ctx) : null });
  return dead ? "dead" : "failed";
}

/** Jobs due now, including expired leases from crashed workers. */
export async function dueJobIds(ctx: EngineContext, limit: number): Promise<string[]> {
  const now = nowIso(ctx);
  const [ready, stale] = await Promise.all([
    ctx.db.collection(C.jobs).where("status", "in", ["queued", "failed"]).where("runAfter", "<=", now).orderBy("runAfter").limit(limit).get(),
    ctx.db.collection(C.jobs).where("status", "==", "running").where("leaseUntil", "<=", now).limit(limit).get(),
  ]);
  return [...new Set([...ready.docs, ...stale.docs].map((d) => d.id))];
}
