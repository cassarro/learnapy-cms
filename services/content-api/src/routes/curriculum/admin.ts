import express, { Router } from "express";
import { z } from "zod";
import {
  approveChangeSet,
  C,
  drainJobs,
  ingestUpload,
  rejectChangeSet,
  requestSync,
  resolveReviewTask,
  retryJob,
  rollbackChangeSet,
} from "@learnapy/curriculum-engine";
import { JOB_STATUSES, layoutProfileSchema, PROGRESS_POLICIES, sourceLimitsSchema, SYNC_FREQUENCIES, type CurriculumSource } from "@learnapy/domain";
import { AppError, asyncHandler, forbidden, notFound, parseInput } from "@learnapy/server-core";
import type { AppDeps } from "../../context.js";
import { requirePrincipal } from "../../middleware/authenticate.js";
import { hasPlatformPermission, requirePlatformPermission } from "../../middleware/authorize.js";
import { auditCurriculum, curriculumDeps, INLINE_JOB_TYPES, getDoc, listDocs, runInline, withEngine } from "./shared.js";

const idParam = z.string().regex(/^[A-Za-z0-9_.-]{1,200}$/);
const params = (raw: unknown) => parseInput(z.object({ id: idParam }), raw, "params");

const sourceUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    syncFrequency: z.enum(SYNC_FREQUENCIES).optional(),
    limits: sourceLimitsSchema.partial().optional(),
    access: z
      .object({ automated: z.enum(["permitted", "not_permitted", "unknown"]), reason: z.string().min(5).max(2000), evidenceUrl: z.url().nullable() })
      .optional(),
  })
  .strict();

const unitPattern = z
  .string()
  .max(200)
  .refine((v) => {
    try {
      new RegExp(v, "i");
      return true;
    } catch {
      return false;
    }
  }, "Must be a valid regular expression")
  .optional();

const uploadQuerySchema = z
  .object({
    url: z.url().max(2000),
    title: z.string().trim().min(2).max(300),
    curriculumWorkspaceId: idParam,
    levelId: idParam,
    trackId: idParam.optional(),
    layoutProfile: layoutProfileSchema,
    academicYear: z.string().max(20).optional(),
    language: z.string().max(20).default("en"),
    excludeUnitPattern: unitPattern,
    includeUnitPattern: unitPattern,
  })
  .strict();

const approveSchema = z
  .object({
    effectiveFrom: z.iso.datetime().nullable().optional(),
    reason: z.string().max(1000).nullable().optional(),
    decisions: z.record(z.string().regex(/^\d+$/), z.object({ decision: z.enum(["accepted", "rejected"]), progressPolicy: z.enum(PROGRESS_POLICIES).optional() })).optional(),
  })
  .strict();
const reasonSchema = z.object({ reason: z.string().trim().min(3).max(1000) }).strict();
const statusQuery = z.object({ status: z.string().max(40).optional(), curriculumWorkspaceId: idParam.optional(), kind: z.string().max(40).optional() }).strict();

const UPLOAD_TYPES = ["application/pdf", "text/html", "text/plain", "application/octet-stream"];

export function curriculumAdminRouter(deps: AppDeps): Router {
  const router = Router();
  const { engine, maxDocumentBytes } = curriculumDeps(deps);
  const db = engine.db;
  const read = requirePlatformPermission(deps, "canonical.read");
  const manage = requirePlatformPermission(deps, "canonical.sources.manage");
  const review = requirePlatformPermission(deps, "canonical.review");

  router.get(
    "/curriculum/admin/sources",
    read,
    asyncHandler(async (_req, res) => {
      const sources = await listDocs<CurriculumSource>(db.collection(C.sources).orderBy("name"));
      const withCounts = await Promise.all(
        sources.map(async (s) => {
          const docs = await db.collection(C.documents).where("sourceId", "==", s.id).count().get();
          return { ...s, documentCount: docs.data().count };
        }),
      );
      res.json({ sources: withCounts });
    }),
  );

  router.get(
    "/curriculum/admin/sources/:id",
    read,
    asyncHandler(async (req, res) => {
      const source = await getDoc<CurriculumSource>(db, C.sources, params(req.params).id);
      if (!source) throw notFound("Source not found");
      res.json({ source });
    }),
  );

  router.put(
    "/curriculum/admin/sources/:id",
    manage,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const body = parseInput(sourceUpdateSchema, req.body, "body");
      const source = await getDoc<CurriculumSource>(db, C.sources, id);
      if (!source) throw notFound("Source not found");
      // Recording that automated access is permitted is a policy decision for platform administrators.
      if (body.access && !hasPlatformPermission(req, "platform.manage")) throw forbidden("Missing permission platform.manage");
      const principal = requirePrincipal(req);
      const now = new Date().toISOString();
      const update: Record<string, unknown> = { updatedAt: now };
      if (body.enabled !== undefined) {
        update["enabled"] = body.enabled;
        if (!body.enabled) update["status"] = "paused";
        else if (source.status === "paused") update["status"] = source.access.automated === "permitted" || source.adapter === "manual-upload" ? "healthy" : "blocked";
      }
      if (body.syncFrequency) update["syncFrequency"] = body.syncFrequency;
      if (body.limits) update["limits"] = { ...source.limits, ...body.limits };
      if (body.access) update["access"] = { ...body.access, reviewedAt: now, reviewedBy: principal.email ?? principal.uid };
      await db.collection(C.sources).doc(id).update(update);
      await auditCurriculum(deps, req, "curriculum.source.updated", { type: "curriculumSource", id }, { fields: Object.keys(body) });
      res.json({ source: await getDoc(db, C.sources, id) });
    }),
  );

  router.post(
    "/curriculum/admin/sources/:id/sync",
    manage,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const principal = requirePrincipal(req);
      try {
        const out = await withEngine(() => requestSync(engine, id, principal.uid, req.correlationId));
        await auditCurriculum(deps, req, "curriculum.sync.requested", { type: "curriculumSource", id }, { runId: out.runId });
        res.status(202).json(out);
      } catch (err) {
        await auditCurriculum(deps, req, "curriculum.sync.refused", { type: "curriculumSource", id }, { reason: (err as Error).message.slice(0, 200) });
        throw err;
      }
    }),
  );

  router.post(
    "/curriculum/admin/sources/:id/uploads",
    manage,
    express.raw({ type: UPLOAD_TYPES, limit: maxDocumentBytes }),
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const q = parseInput(uploadQuerySchema, req.query, "query");
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new AppError("VALIDATION_FAILED", "Upload a PDF, HTML or plain-text body", [{ path: "body", message: `Content-Type must be one of ${UPLOAD_TYPES.join(", ")}` }]);
      }
      const principal = requirePrincipal(req);
      const out = await withEngine(() =>
        ingestUpload(engine, {
          sourceId: id,
          url: q.url,
          title: q.title,
          bytes: new Uint8Array(req.body as Buffer),
          contentType: req.get("content-type") ?? "application/octet-stream",
          classification: {
            curriculumWorkspaceId: q.curriculumWorkspaceId,
            levelId: q.levelId,
            trackId: q.trackId ?? null,
            academicYear: q.academicYear ?? null,
            language: q.language,
            layoutProfile: q.layoutProfile,
            layoutOptions: { ...(q.excludeUnitPattern ? { excludeUnitPattern: q.excludeUnitPattern } : {}), ...(q.includeUnitPattern ? { includeUnitPattern: q.includeUnitPattern } : {}) },
          },
          uploadedBy: principal.uid,
          requestId: req.correlationId,
        }),
      );
      await auditCurriculum(deps, req, "curriculum.document.uploaded", { type: "curriculumDocument", id: out.documentId }, { versionId: out.versionId, outcome: out.outcome, url: q.url });
      res.status(202).json(out);
    }),
  );

  router.get(
    "/curriculum/admin/sources/:id/documents",
    read,
    asyncHandler(async (req, res) => {
      const documents = await listDocs(db.collection(C.documents).where("sourceId", "==", params(req.params).id));
      documents.sort((a, b) => String(a["url"]).localeCompare(String(b["url"])));
      res.json({ documents });
    }),
  );

  router.get(
    "/curriculum/admin/sources/:id/sync-runs",
    read,
    asyncHandler(async (req, res) => {
      const runs = await listDocs(db.collection(C.syncRuns).where("sourceId", "==", params(req.params).id).orderBy("createdAt", "desc").limit(50));
      res.json({ runs });
    }),
  );

  router.get(
    "/curriculum/admin/documents/:id",
    read,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const document = await getDoc(db, C.documents, id);
      if (!document) throw notFound("Document not found");
      const versions = await listDocs(db.collection(C.documentVersions).where("documentId", "==", id));
      versions.sort((a, b) => String(b["retrievedAt"]).localeCompare(String(a["retrievedAt"])));
      const runs = await listDocs(db.collection(C.extractionRuns).where("documentId", "==", id));
      res.json({ document, versions, extractionRuns: runs });
    }),
  );

  router.get(
    "/curriculum/admin/change-sets",
    read,
    asyncHandler(async (req, res) => {
      const q = parseInput(statusQuery, req.query, "query");
      let query: FirebaseFirestore.Query = db.collection(C.changeSets);
      if (q.status) query = query.where("status", "==", q.status);
      if (q.curriculumWorkspaceId) query = query.where("curriculumWorkspaceId", "==", q.curriculumWorkspaceId);
      const sets = await listDocs(query.orderBy("createdAt", "desc").limit(100));
      const documents = new Map((await Promise.all([...new Set(sets.map((s) => String(s["documentId"])))].map((id) => getDoc(db, C.documents, id)))).filter(Boolean).map((d) => [d!.id, d!]));
      res.json({ changeSets: sets.map(({ applied: _a, ...s }) => ({ ...s, documentTitle: documents.get(String(s["documentId"]))?.["title"] ?? null })) });
    }),
  );

  router.get(
    "/curriculum/admin/change-sets/:id",
    read,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const set = await getDoc(db, C.changeSets, id);
      if (!set) throw notFound("Change set not found");
      const changes = await listDocs(db.collection(C.changeSets).doc(id).collection("changes").orderBy("index"));
      const document = set["documentId"] ? await getDoc(db, C.documents, String(set["documentId"])) : null;
      const { applied: _a, ...rest } = set;
      res.json({ changeSet: { ...rest, documentTitle: document?.["title"] ?? null, documentUrl: document?.["url"] ?? null }, changes: changes.map(({ id: _id, ...c }) => c) });
    }),
  );

  router.post(
    "/curriculum/admin/change-sets/:id/approve",
    review,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const body = parseInput(approveSchema, req.body ?? {}, "body");
      const principal = requirePrincipal(req);
      const out = await withEngine(() => approveChangeSet(engine, id, principal.uid, body));
      await auditCurriculum(deps, req, "curriculum.changeset.approved", { type: "curriculumChangeSet", id }, { effectiveFrom: body.effectiveFrom ?? null, decisions: Object.keys(body.decisions ?? {}).length });
      if (out.status === "applying") {
        await runInline(engine, out.jobId);
        await drainJobs(engine, 3, { types: INLINE_JOB_TYPES }).catch(() => 0);
      }
      res.status(202).json(out);
    }),
  );

  router.post(
    "/curriculum/admin/change-sets/:id/reject",
    review,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const { reason } = parseInput(reasonSchema, req.body, "body");
      await withEngine(() => rejectChangeSet(engine, id, requirePrincipal(req).uid, reason));
      await auditCurriculum(deps, req, "curriculum.changeset.rejected", { type: "curriculumChangeSet", id }, { reason });
      res.status(204).end();
    }),
  );

  router.post(
    "/curriculum/admin/change-sets/:id/rollback",
    review,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      const { reason } = parseInput(reasonSchema, req.body, "body");
      await withEngine(() => rollbackChangeSet(engine, id, requirePrincipal(req).uid, reason));
      await auditCurriculum(deps, req, "curriculum.changeset.rolled_back", { type: "curriculumChangeSet", id }, { reason });
      await drainJobs(engine, 3, { types: INLINE_JOB_TYPES }).catch(() => 0);
      res.status(204).end();
    }),
  );

  router.get(
    "/curriculum/admin/review-tasks",
    read,
    asyncHandler(async (req, res) => {
      const q = parseInput(statusQuery, req.query, "query");
      let query: FirebaseFirestore.Query = db.collection(C.reviewTasks).where("status", "==", q.status ?? "open");
      if (q.kind) query = query.where("kind", "==", q.kind);
      const tasks = (await listDocs(query.limit(200))).filter((t) => q.kind || t["kind"] !== "alignment_review");
      tasks.sort((a, b) => String(b["createdAt"]).localeCompare(String(a["createdAt"])));
      res.json({ tasks });
    }),
  );

  router.post(
    "/curriculum/admin/review-tasks/:id/dismiss",
    review,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      await resolveReviewTask(engine, id, requirePrincipal(req).uid, "dismissed");
      await auditCurriculum(deps, req, "curriculum.review_task.dismissed", { type: "curriculumReviewTask", id });
      res.status(204).end();
    }),
  );

  router.get(
    "/curriculum/admin/health",
    read,
    asyncHandler(async (_req, res) => {
      const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
      const day = new Date().toISOString().slice(0, 10);
      const [sources, jobsByStatus, failedExtractions, openTasks, pendingReviews, usage, recentRuns] = await Promise.all([
        listDocs<CurriculumSource>(db.collection(C.sources)),
        Promise.all(JOB_STATUSES.map(async (s) => [s, await count(db.collection(C.jobs).where("status", "==", s))] as const)),
        count(db.collection(C.documentVersions).where("extractionStatus", "==", "failed")),
        count(db.collection(C.reviewTasks).where("status", "==", "open")),
        count(db.collection(C.changeSets).where("status", "==", "pending_review")),
        getDoc(db, C.usage, day),
        listDocs(db.collection(C.syncRuns).orderBy("createdAt", "desc").limit(10)),
      ]);
      res.json({
        sources: sources.map((s) => ({ id: s.id, name: s.name, status: s.status, enabled: s.enabled, access: s.access.automated, lastAttemptedSyncAt: s.lastAttemptedSyncAt, lastSuccessfulSyncAt: s.lastSuccessfulSyncAt, nextScheduledSyncAt: s.nextScheduledSyncAt, lastError: s.lastError })),
        jobs: Object.fromEntries(jobsByStatus),
        failedExtractions,
        openReviewTasks: openTasks,
        pendingChangeSets: pendingReviews,
        usageToday: usage ?? { extractions: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 },
        recentRuns,
      });
    }),
  );

  router.get(
    "/curriculum/admin/jobs",
    read,
    asyncHandler(async (req, res) => {
      const q = parseInput(statusQuery, req.query, "query");
      let query: FirebaseFirestore.Query = db.collection(C.jobs);
      if (q.status) query = query.where("status", "==", q.status);
      const jobs = await listDocs(query.orderBy("createdAt", "desc").limit(100));
      res.json({ jobs });
    }),
  );

  router.post(
    "/curriculum/admin/jobs/:id/retry",
    manage,
    asyncHandler(async (req, res) => {
      const { id } = params(req.params);
      if (!(await getDoc(db, C.jobs, id))) throw notFound("Job not found");
      await retryJob(engine, id);
      await auditCurriculum(deps, req, "curriculum.job.retried", { type: "curriculumJob", id });
      res.status(202).json({ jobId: id });
    }),
  );

  return router;
}
