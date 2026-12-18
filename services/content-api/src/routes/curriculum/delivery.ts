import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { C } from "@learnapy/curriculum-engine";
import type { ChangeSet, ContentAlignment, CurriculumChange, CurriculumWorkspace, LearningObjective, ObjectiveRevision } from "@learnapy/domain";
import { AppError, asyncHandler, notFound, parseInput } from "@learnapy/server-core";
import type { AppDeps } from "../../context.js";
import { curriculumDeps, getDoc, listDocs } from "./shared.js";

const id = z.string().regex(/^[A-Za-z0-9_.-]{1,200}$/);
const APPLIED: ChangeSet["status"][] = ["approved", "auto_applied", "rolled_back"];
const DELIVERED_REVISIONS = new Set(["current", "superseded", "approved"]);

function deliveryAuth(deps: AppDeps): RequestHandler {
  const { delivery } = curriculumDeps(deps);
  return asyncHandler(async (req, _res, next) => {
    const header = req.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) throw new AppError("UNAUTHENTICATED", "Missing bearer token");
    try {
      const caller = await delivery.verify(match[1]!.trim());
      req.log.info({ deliveryCaller: caller.principal, via: caller.via }, "delivery request");
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, "delivery authentication failed");
      throw new AppError("UNAUTHENTICATED", "Invalid delivery credentials");
    }
    next();
  });
}

const publicObjective = (o: LearningObjective & { order?: number }) => ({
  objectiveId: o.id,
  revisionId: o.currentRevisionId,
  curriculumWorkspaceId: o.curriculumWorkspaceId,
  levelId: o.levelId,
  trackId: o.trackId,
  status: o.status,
  officialCode: o.current?.officialCode ?? null,
  strand: o.current?.strand ?? null,
  topic: o.current?.topic ?? null,
  officialWording: o.current?.officialWording ?? null,
  language: o.current?.language ?? null,
  order: o.order ?? null,
});

/**
 * Server-to-server Delivery API for the Learnapy PWA (docs/CURRICULUM-ENGINE.md §11.2).
 * Serves approved curriculum and published content only; no Studio session is accepted.
 */
export function deliveryRouter(deps: AppDeps): Router {
  const router = Router();
  const { engine } = curriculumDeps(deps);
  const db = engine.db;
  router.use(deliveryAuth(deps));

  router.get(
    "/curricula",
    asyncHandler(async (_req, res) => {
      const [cws, subjects, levels, tracks] = await Promise.all([
        listDocs<CurriculumWorkspace>(db.collection(C.curriculumWorkspaces).where("status", "==", "active")),
        listDocs(db.collection(C.subjects)),
        listDocs(db.collection(C.levels)),
        listDocs(db.collection(C.tracks)),
      ]);
      res.json({
        curricula: cws.map((cw) => ({
          id: cw.id,
          jurisdictionId: cw.jurisdictionId,
          frameworkId: cw.frameworkId,
          subjectId: cw.subjectId,
          subjectNames: subjects.find((x) => x.id === cw.subjectId)?.["names"] ?? null,
          stageId: cw.stageId,
          language: cw.language,
          levels: levels.filter((l) => cw.levelIds.includes(l.id)),
          tracks: tracks.filter((t) => cw.trackIds.includes(t.id)),
        })),
      });
    }),
  );

  router.get(
    "/curricula/:cwId/objectives",
    asyncHandler(async (req, res) => {
      const { cwId } = parseInput(z.object({ cwId: id }), req.params, "params");
      const q = parseInput(
        z.object({ levelId: id.optional(), trackId: z.union([id, z.literal("none")]).optional(), cursor: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(500).default(200) }).strict(),
        req.query,
        "query",
      );
      let query: FirebaseFirestore.Query = db.collection(C.objectives).where("curriculumWorkspaceId", "==", cwId).where("status", "==", "active");
      if (q.levelId) query = query.where("levelId", "==", q.levelId);
      let rows = await listDocs<LearningObjective & { order?: number }>(query);
      if (q.trackId) rows = rows.filter((o) => (q.trackId === "none" ? o.trackId === null : o.trackId === q.trackId));
      rows.sort((a, b) => a.scopeKey.localeCompare(b.scopeKey) || (a.order ?? 0) - (b.order ?? 0));
      const page = rows.slice(q.cursor, q.cursor + q.limit);
      res.json({ objectives: page.map(publicObjective), nextCursor: q.cursor + q.limit < rows.length ? String(q.cursor + q.limit) : null });
    }),
  );

  router.get(
    "/objectives/:objectiveId",
    asyncHandler(async (req, res) => {
      const { objectiveId } = parseInput(z.object({ objectiveId: id }), req.params, "params");
      const o = await getDoc<LearningObjective>(db, C.objectives, objectiveId);
      if (!o || o.status === "pending") throw notFound("Objective not found");
      const revisions = (await listDocs<ObjectiveRevision>(db.collection(C.revisions).where("objectiveId", "==", objectiveId)))
        .filter((r) => DELIVERED_REVISIONS.has(r.status))
        .sort((a, b) => a.revisionNumber - b.revisionNumber);
      res.json({
        objective: publicObjective(o),
        revisions: revisions.map((r) => ({ revisionId: r.id, revisionNumber: r.revisionNumber, status: r.status, officialCode: r.officialCode, officialWording: r.officialWording, changeType: r.changeType, approvedAt: r.approvedAt })),
        supersededBy: o.supersededBy,
      });
    }),
  );

  router.get(
    "/objective-changes",
    asyncHandler(async (req, res) => {
      const { since, curriculumWorkspaceId } = parseInput(z.object({ since: z.iso.datetime(), curriculumWorkspaceId: id.optional() }).strict(), req.query, "query");
      let query: FirebaseFirestore.Query = db.collection(C.changeSets).where("status", "in", APPLIED).where("appliedAt", ">", since);
      if (curriculumWorkspaceId) query = query.where("curriculumWorkspaceId", "==", curriculumWorkspaceId);
      const sets = (await listDocs<ChangeSet>(query.orderBy("appliedAt").limit(50))).filter((s) => s.appliedAt);
      const feed = await Promise.all(
        sets.map(async (s) => {
          const changes = (await db.collection(C.changeSets).doc(s.id).collection("changes").orderBy("index").get()).docs.map((d) => d.data() as CurriculumChange);
          return {
            changeSetId: s.id,
            curriculumWorkspaceId: s.curriculumWorkspaceId,
            levelId: s.levelId,
            trackId: s.trackId,
            status: s.status,
            appliedAt: s.appliedAt,
            effectiveFrom: s.effectiveFrom,
            changes: changes
              .filter((c) => c.type !== "unchanged" && c.decision !== "rejected")
              .map((c) => ({ type: c.type, objectiveId: c.objectiveId, fromRevisionId: c.before?.revisionId ?? null, progressPolicy: c.progressPolicy })),
          };
        }),
      );
      res.json({ changeSets: feed, nextSince: feed.at(-1)?.appliedAt ?? since });
    }),
  );

  router.get(
    "/objectives/:objectiveId/content",
    asyncHandler(async (req, res) => {
      const { objectiveId } = parseInput(z.object({ objectiveId: id }), req.params, "params");
      const { workspaceId } = parseInput(z.object({ workspaceId: id }).strict(), req.query, "query");
      const alignments = await listDocs<ContentAlignment>(
        db.collection(C.alignments).where("objectiveId", "==", objectiveId).where("workspaceId", "==", workspaceId).where("packageStatus", "==", "published"),
      );
      const usable = alignments.filter((a) => a.status === "aligned" || a.status === "partially_aligned");
      res.json({ content: usable.map((a) => ({ type: a.contentRef.type, id: a.contentRef.id, version: a.contentRef.version, strength: a.strength, revisionId: a.revisionId })) });
    }),
  );

  return router;
}
