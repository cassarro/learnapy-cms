import type { Request } from "express";
import { ZodError } from "zod";
import type { Firestore, Query } from "firebase-admin/firestore";
import { EngineConflict, runJob, SyncRefused, type EngineContext } from "@learnapy/curriculum-engine";
import { AppError, conflict, notFound, validationError } from "@learnapy/server-core";
import type { AppDeps, CurriculumDeps } from "../../context.js";
import { requirePrincipal } from "../../middleware/authenticate.js";

export function curriculumDeps(deps: AppDeps): CurriculumDeps {
  if (!deps.curriculum) throw new Error("Curriculum routes require deps.curriculum");
  return deps.curriculum;
}

export async function listDocs<T = Record<string, unknown>>(query: Query): Promise<(T & { id: string })[]> {
  const snap = await query.get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
}

export async function getDoc<T = Record<string, unknown>>(db: Firestore, collection: string, id: string): Promise<(T & { id: string }) | null> {
  const snap = await db.collection(collection).doc(id).get();
  return snap.exists ? ({ id: snap.id, ...(snap.data() as T) } as T & { id: string }) : null;
}

/** Maps engine errors to the API error envelope. */
export function engineError(err: unknown): unknown {
  if (err instanceof EngineConflict) {
    if (err.code === "NOT_FOUND") return notFound(err.message);
    if (err.code === "UNRESOLVED_CHANGES") return new AppError("UNRESOLVED_CHANGES", err.message);
    return conflict(err.message);
  }
  if (err instanceof SyncRefused) {
    if (err.code === "SOURCE_NOT_FOUND") return notFound(err.message);
    if (err.code === "SOURCE_ACCESS_NOT_PERMITTED") return new AppError("SOURCE_ACCESS_NOT_PERMITTED", err.message, err.runId ? [{ path: "runId", message: err.runId }] : undefined);
    if (err.code === "DOMAIN_NOT_ALLOWED") return new AppError("VALIDATION_FAILED", err.message, [{ path: "query.url", message: err.message }]);
    return conflict(err.message);
  }
  if (err instanceof ZodError) return validationError(err, "body");
  return err;
}

export async function withEngine<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw engineError(err);
  }
}

export function auditCurriculum(deps: AppDeps, req: Request, action: string, target: { type: string; id: string }, metadata?: Record<string, unknown>, scope?: { organisationId: string; workspaceId: string }) {
  const principal = requirePrincipal(req);
  return deps.audit.record({
    action,
    outcome: "success",
    actor: { uid: principal.uid, email: principal.email },
    target,
    organisationId: scope?.organisationId ?? null,
    workspaceId: scope?.workspaceId ?? null,
    correlationId: req.correlationId,
    ...(metadata ? { metadata } : {}),
  });
}

/** Fast, local follow-up jobs the API runs inline after a reviewer action; everything else is left to the worker. */
export const INLINE_JOB_TYPES = ["curriculum.apply-change-set", "curriculum.rollback-change-set", "content.alignment-impact", "curriculum.recompute-coverage"] as const;

/** Best-effort inline execution so reviewers see results immediately; the worker picks up anything left. */
export async function runInline(engine: EngineContext, jobId: string): Promise<void> {
  await runJob(engine, jobId).catch((err: unknown) => engine.logger.warn({ err, jobId }, "inline job run failed; worker will retry"));
}
