import { Router, type Request } from "express";
import { z } from "zod";
import {
  C,
  createPackage,
  drainJobs,
  enqueueCoverage,
  recomputeCoverageJob,
  resolveAlignmentReview,
  setPackageAlignments,
  setPackageStatus,
  type OrgScope,
} from "@learnapy/curriculum-engine";
import { PACKAGE_KINDS, PACKAGE_STATUSES, type CurriculumWorkspace, type LearningPackage } from "@learnapy/domain";
import { AppError, asyncHandler, forbidden, notFound, parseInput } from "@learnapy/server-core";
import type { AppDeps, WorkspaceContext } from "../../context.js";
import { requirePrincipal } from "../../middleware/authenticate.js";
import { requireWorkspacePermission, workspaceContext } from "../../middleware/authorize.js";
import { auditCurriculum, curriculumDeps, INLINE_JOB_TYPES, getDoc, listDocs, withEngine } from "./shared.js";

const id = z.string().regex(/^[A-Za-z0-9_.-]{1,200}$/);
const linksSchema = z.object({ curriculumWorkspaceIds: z.array(id).max(50) }).strict();
const supplementarySchema = z
  .object({
    curriculumWorkspaceId: id,
    levelId: id,
    trackId: id.nullable().default(null),
    code: z.string().trim().max(40).nullable().default(null),
    wording: z.string().trim().min(5).max(2000),
    relatedObjectiveIds: z.array(id).max(20).default([]),
  })
  .strict();
const packageSchema = z
  .object({ title: z.string().trim().min(2).max(200), kind: z.enum(PACKAGE_KINDS), curriculumWorkspaceId: id, levelId: id, trackId: id.nullable().default(null) })
  .strict();
const statusSchema = z.object({ status: z.enum(PACKAGE_STATUSES) }).strict();
const alignmentsSchema = z.object({ alignments: z.array(z.object({ objectiveId: id, strength: z.enum(["full", "partial"]) }).strict()).max(200) }).strict();
const resolveSchema = z.object({ resolution: z.enum(["confirm", "partial", "unmap"]) }).strict();
const cwQuery = z.object({ curriculumWorkspaceId: id.optional() }).strict();

function scopeOf(ctx: WorkspaceContext): OrgScope {
  return { organisationId: ctx.workspace.organisationId, workspaceId: ctx.workspace.id, curriculumWorkspaceIds: ctx.workspace.curriculumWorkspaceIds ?? [] };
}

function auditScope(ctx: WorkspaceContext) {
  return { organisationId: ctx.workspace.organisationId, workspaceId: ctx.workspace.id };
}

function requireAny(req: Request, ...permissions: Parameters<WorkspaceContext["access"]["permissions"]["has"]>[0][]) {
  const { access } = workspaceContext(req);
  if (!permissions.some((p) => access.permissions.has(p))) throw forbidden(`Missing permission ${permissions.join(" or ")}`);
}

export function curriculumOrgRouter(deps: AppDeps): Router {
  const router = Router();
  const { engine } = curriculumDeps(deps);
  const db = engine.db;
  const base = "/workspaces/:workspaceId";

  router.get(
    `${base}/curriculum-links`,
    requireWorkspacePermission(deps, "curriculum.read"),
    asyncHandler(async (req, res) => {
      res.json({ curriculumWorkspaceIds: workspaceContext(req).workspace.curriculumWorkspaceIds ?? [] });
    }),
  );

  router.put(
    `${base}/curriculum-links`,
    requireWorkspacePermission(deps, "curriculum.manage"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const { curriculumWorkspaceIds } = parseInput(linksSchema, req.body, "body");
      const unique = [...new Set(curriculumWorkspaceIds)];
      const found = unique.length ? await db.getAll(...unique.map((cw) => db.collection(C.curriculumWorkspaces).doc(cw))) : [];
      const missing = found.filter((s) => !s.exists || (s.data() as CurriculumWorkspace).status !== "active").map((s) => s.id);
      if (missing.length) throw new AppError("VALIDATION_FAILED", "Unknown curriculum", missing.map((m) => ({ path: "curriculumWorkspaceIds", message: `Unknown curriculum ${m}` })));
      await db.collection(C.workspaces).doc(ctx.workspace.id).update({ curriculumWorkspaceIds: unique, updatedAt: new Date() });
      const added = unique.filter((cw) => !(ctx.workspace.curriculumWorkspaceIds ?? []).includes(cw));
      for (const cw of added) await enqueueCoverage(engine, [ctx.workspace.id], cw, "linked");
      await auditCurriculum(deps, req, "workspace.curriculum_links.updated", { type: "workspace", id: ctx.workspace.id }, { curriculumWorkspaceIds: unique }, auditScope(ctx));
      res.json({ curriculumWorkspaceIds: unique });
    }),
  );

  router.get(
    `${base}/coverage`,
    requireWorkspacePermission(deps, "curriculum.read"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const q = parseInput(cwQuery, req.query, "query");
      const linked = ctx.workspace.curriculumWorkspaceIds ?? [];
      const targets = q.curriculumWorkspaceId ? [q.curriculumWorkspaceId] : linked;
      if (q.curriculumWorkspaceId && !linked.includes(q.curriculumWorkspaceId)) throw notFound("This workspace has not selected that curriculum");
      const snapshots = await Promise.all(
        targets.map(async (cw) => {
          const docId = `${ctx.workspace.id}__${cw}`;
          let snap = await getDoc(db, C.coverage, docId);
          if (!snap) {
            await recomputeCoverageJob(engine, { workspaceId: ctx.workspace.id, curriculumWorkspaceId: cw });
            snap = await getDoc(db, C.coverage, docId);
          }
          return snap;
        }),
      );
      res.json({ coverage: snapshots.filter(Boolean) });
    }),
  );

  router.get(
    `${base}/supplementary-objectives`,
    requireWorkspacePermission(deps, "objectives.read"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const items = await listDocs(db.collection(C.supplementary).where("workspaceId", "==", ctx.workspace.id));
      res.json({ supplementaryObjectives: items.sort((a, b) => String(a["createdAt"]).localeCompare(String(b["createdAt"]))) });
    }),
  );

  router.post(
    `${base}/supplementary-objectives`,
    requireWorkspacePermission(deps, "objectives.manage"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const body = parseInput(supplementarySchema, req.body, "body");
      if (!(ctx.workspace.curriculumWorkspaceIds ?? []).includes(body.curriculumWorkspaceId)) throw new AppError("CONFLICT", "This workspace has not selected that curriculum");
      const ref = db.collection(C.supplementary).doc();
      const doc = { ...body, organisationId: ctx.workspace.organisationId, workspaceId: ctx.workspace.id, createdAt: new Date().toISOString(), createdBy: requirePrincipal(req).uid };
      await ref.set(doc);
      await auditCurriculum(deps, req, "objectives.supplementary.created", { type: "supplementaryObjective", id: ref.id }, undefined, auditScope(ctx));
      res.status(201).json({ supplementaryObjective: { id: ref.id, ...doc } });
    }),
  );

  router.get(
    `${base}/learning-packages`,
    requireWorkspacePermission(deps, "content.read"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const packages = await listDocs<LearningPackage>(db.collection(C.packages).where("workspaceId", "==", ctx.workspace.id));
      const alignments = await listDocs(db.collection(C.alignments).where("workspaceId", "==", ctx.workspace.id));
      res.json({
        packages: packages
          .sort((a, b) => a.title.localeCompare(b.title))
          .map((p) => ({ ...p, alignments: alignments.filter((a) => (a["contentRef"] as { id: string }).id === p.id) })),
      });
    }),
  );

  router.post(
    `${base}/learning-packages`,
    requireWorkspacePermission(deps, "content.create"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const body = parseInput(packageSchema, req.body, "body");
      const pkg = await withEngine(() => createPackage(engine, scopeOf(ctx), body, requirePrincipal(req).uid));
      await auditCurriculum(deps, req, "content.package.created", { type: "learningPackage", id: pkg.id }, { kind: pkg.kind }, auditScope(ctx));
      res.status(201).json({ package: pkg });
    }),
  );

  router.patch(
    `${base}/learning-packages/:packageId/status`,
    requireWorkspacePermission(deps, "content.read"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const { packageId } = parseInput(z.object({ packageId: id }), { packageId: req.params["packageId"] }, "params");
      const { status } = parseInput(statusSchema, req.body, "body");
      if (status === "published") requireAny(req, "publishing.publish");
      else if (status === "approved") requireAny(req, "review.decide");
      else requireAny(req, "content.edit");
      const pkg = await withEngine(() => setPackageStatus(engine, scopeOf(ctx), packageId, status));
      await auditCurriculum(deps, req, "content.package.status_changed", { type: "learningPackage", id: packageId }, { status }, auditScope(ctx));
      await drainJobs(engine, 2, { types: INLINE_JOB_TYPES }).catch(() => 0);
      res.json({ package: pkg });
    }),
  );

  router.put(
    `${base}/learning-packages/:packageId/alignments`,
    requireWorkspacePermission(deps, "content.edit"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const { packageId } = parseInput(z.object({ packageId: id }), { packageId: req.params["packageId"] }, "params");
      const { alignments } = parseInput(alignmentsSchema, req.body, "body");
      const out = await withEngine(() => setPackageAlignments(engine, scopeOf(ctx), packageId, alignments));
      await auditCurriculum(deps, req, "content.alignments.updated", { type: "learningPackage", id: packageId }, { count: out.length }, auditScope(ctx));
      await drainJobs(engine, 2, { types: INLINE_JOB_TYPES }).catch(() => 0);
      res.json({ alignments: out });
    }),
  );

  router.get(
    `${base}/alignment-reviews`,
    requireWorkspacePermission(deps, "content.read"),
    asyncHandler(async (req, res) => {
      const ctx = workspaceContext(req);
      const tasks = await listDocs(db.collection(C.reviewTasks).where("workspaceId", "==", ctx.workspace.id).where("kind", "==", "alignment_review").where("status", "==", "open"));
      res.json({ tasks: tasks.sort((a, b) => String(b["createdAt"]).localeCompare(String(a["createdAt"]))) });
    }),
  );

  router.post(
    `${base}/alignment-reviews/:taskId/resolve`,
    requireWorkspacePermission(deps, "content.read"),
    asyncHandler(async (req, res) => {
      requireAny(req, "content.edit", "review.decide");
      const ctx = workspaceContext(req);
      const { taskId } = parseInput(z.object({ taskId: id }), { taskId: req.params["taskId"] }, "params");
      const { resolution } = parseInput(resolveSchema, req.body, "body");
      await withEngine(() => resolveAlignmentReview(engine, scopeOf(ctx), taskId, resolution, requirePrincipal(req).uid));
      await auditCurriculum(deps, req, "content.alignment_review.resolved", { type: "curriculumReviewTask", id: taskId }, { resolution }, auditScope(ctx));
      await drainJobs(engine, 2, { types: INLINE_JOB_TYPES }).catch(() => 0);
      res.status(204).end();
    }),
  );

  return router;
}
