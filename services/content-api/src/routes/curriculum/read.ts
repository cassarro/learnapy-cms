import { Router, type Request } from "express";
import { z } from "zod";
import { C, tokens } from "@learnapy/curriculum-engine";
import type { ContentAlignment, CurriculumVersion, CurriculumWorkspace, LearningObjective, ObjectiveRevision, Permission } from "@learnapy/domain";
import { asyncHandler, forbidden, notFound, parseInput } from "@learnapy/server-core";
import type { AppDeps, WorkspaceContext } from "../../context.js";
import { authorizeWorkspace, hasPlatformPermission } from "../../middleware/authorize.js";
import { curriculumDeps, getDoc, listDocs } from "./shared.js";

const id = z.string().regex(/^[A-Za-z0-9_.-]{1,200}$/);
const APPROVED_VERSION_STATUSES = new Set(["current", "superseded", "future", "rolled_back", "withdrawn"]);
const HIDDEN_REVISION_STATUSES = new Set(["proposed", "rejected", "rolled_back"]);

const workspaceQuery = z.object({ workspaceId: id.optional() }).passthrough();
const objectivesQuery = z
  .object({
    workspaceId: id.optional(),
    levelId: id.optional(),
    trackId: z.union([id, z.literal("none")]).optional(),
    strand: z.string().max(200).optional(),
    q: z.string().trim().max(200).optional(),
    status: z.enum(["active", "withdrawn", "all"]).default("active"),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    cursor: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export interface ReaderAccess {
  /** Curriculum staff (canonical.read) may see candidates and internal state. */
  staff: boolean;
  workspace: WorkspaceContext | null;
}

/**
 * Canonical data is platform-level. Curriculum staff read it directly; everyone else
 * reads it through an organisation workspace in which they hold `permission`.
 */
export async function readerAccess(deps: AppDeps, req: Request, permission: Permission): Promise<ReaderAccess> {
  const { workspaceId } = parseInput(workspaceQuery, req.query, "query");
  const staff = hasPlatformPermission(req, "canonical.read");
  if (staff) return { staff, workspace: workspaceId ? await authorizeWorkspace(deps, req, workspaceId, permission).catch(() => null) : null };
  if (!workspaceId) throw forbidden("Pass ?workspaceId= for a workspace you can access");
  return { staff, workspace: await authorizeWorkspace(deps, req, workspaceId, permission) };
}

export function curriculumReadRouter(deps: AppDeps): Router {
  const router = Router();
  const { engine } = curriculumDeps(deps);
  const db = engine.db;

  const taxonomy = async () => {
    const [jurisdictions, frameworks, subjects, stages, levels, tracks] = await Promise.all([C.jurisdictions, C.frameworks, C.subjects, C.stages, C.levels, C.tracks].map(async (c) => (await listDocs<{ order?: number }>(db.collection(c))).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))));
    if (!jurisdictions || !frameworks || !subjects || !stages || !levels || !tracks) throw new Error("taxonomy load failed");
    return { jurisdictions, frameworks, subjects, stages, levels, tracks };
  };

  router.get(
    "/curriculum/catalog",
    asyncHandler(async (req, res) => {
      const access = await readerAccess(deps, req, "curriculum.read");
      const [tax, cws] = await Promise.all([taxonomy(), listDocs<CurriculumWorkspace>(db.collection(C.curriculumWorkspaces).where("status", "==", "active"))]);
      const linked = new Set(access.workspace?.workspace.curriculumWorkspaceIds ?? []);
      const curricula = await Promise.all(
        cws.map(async (cw) => {
          const [active, versions, pending] = await Promise.all([
            db.collection(C.objectives).where("curriculumWorkspaceId", "==", cw.id).where("status", "==", "active").count().get(),
            listDocs<CurriculumVersion>(db.collection(C.versions).where("curriculumWorkspaceId", "==", cw.id).where("status", "in", ["current", "future"])),
            access.staff ? db.collection(C.changeSets).where("curriculumWorkspaceId", "==", cw.id).where("status", "==", "pending_review").count().get() : null,
          ]);
          return {
            ...cw,
            linked: linked.has(cw.id),
            activeObjectives: active.data().count,
            versions: versions.map((v) => ({ id: v.id, scopeKey: v.scopeKey, levelId: v.levelId, trackId: v.trackId, label: v.label, academicYear: v.academicYear, status: v.status, effectiveFrom: v.effectiveFrom, objectiveCount: v.objectiveCount })),
            pendingChangeSets: pending ? pending.data().count : null,
          };
        }),
      );
      // Real jurisdictions (with a country code) first, then subject order, so synthetic demo data never leads.
      const rank = (cw: CurriculumWorkspace) => {
        const j = tax.jurisdictions.findIndex((x) => x.id === cw.jurisdictionId);
        const real = (tax.jurisdictions[j] as { countryCode?: string | null } | undefined)?.countryCode ? 0 : 1;
        return [real, j, tax.subjects.findIndex((x) => x.id === cw.subjectId)] as const;
      };
      curricula.sort((a, b) => {
        const [ra, rb] = [rank(a), rank(b)];
        return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2] || a.id.localeCompare(b.id);
      });
      res.json({ ...tax, curricula, staff: access.staff });
    }),
  );

  router.get(
    "/curriculum/workspaces/:cwId",
    asyncHandler(async (req, res) => {
      const access = await readerAccess(deps, req, "curriculum.read");
      const { cwId } = parseInput(z.object({ cwId: id }), req.params, "params");
      const cw = await getDoc<CurriculumWorkspace>(db, C.curriculumWorkspaces, cwId);
      if (!cw) throw notFound("Curriculum not found");
      const [objectives, versions, tax] = await Promise.all([
        listDocs<LearningObjective>(db.collection(C.objectives).where("curriculumWorkspaceId", "==", cwId).where("status", "==", "active").select("levelId", "trackId", "order", "current.strand", "current.topic")),
        listDocs<CurriculumVersion>(db.collection(C.versions).where("curriculumWorkspaceId", "==", cwId)),
        taxonomy(),
      ]);
      const scopes = new Map<string, { levelId: string; trackId: string | null; count: number; strands: Map<string, { code: string | null; title: string | null; count: number; first: number }> }>();
      for (const o of objectives) {
        const key = `${o.levelId}__${o.trackId ?? ""}`;
        const scope = scopes.get(key) ?? { levelId: o.levelId, trackId: o.trackId ?? null, count: 0, strands: new Map() };
        scope.count++;
        const s = o.current?.strand ?? { code: null, title: null };
        const sk = `${s.code ?? ""}|${s.title ?? ""}`;
        const strand = scope.strands.get(sk) ?? { code: s.code, title: s.title, count: 0, first: Number.MAX_SAFE_INTEGER };
        strand.count++;
        strand.first = Math.min(strand.first, (o as { order?: number }).order ?? Number.MAX_SAFE_INTEGER);
        scope.strands.set(sk, strand);
        scopes.set(key, scope);
      }
      res.json({
        curriculum: cw,
        subject: tax.subjects.find((s) => s.id === cw.subjectId) ?? null,
        stage: tax.stages.find((s) => s.id === cw.stageId) ?? null,
        framework: tax.frameworks.find((f) => f.id === cw.frameworkId) ?? null,
        levels: tax.levels.filter((l) => cw.levelIds.includes(l.id)),
        tracks: tax.tracks.filter((t) => cw.trackIds.includes(t.id)),
        // Strands in the order they appear in the official document.
        scopes: [...scopes.values()].map((s) => ({ ...s, strands: [...s.strands.values()].sort((a, b) => a.first - b.first).map(({ first: _f, ...rest }) => rest) })),
        versions: versions.filter((v) => access.staff || APPROVED_VERSION_STATUSES.has(v.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        staff: access.staff,
      });
    }),
  );

  router.get(
    "/curriculum/workspaces/:cwId/versions",
    asyncHandler(async (req, res) => {
      const access = await readerAccess(deps, req, "curriculum.read");
      const { cwId } = parseInput(z.object({ cwId: id }), req.params, "params");
      const versions = await listDocs<CurriculumVersion>(db.collection(C.versions).where("curriculumWorkspaceId", "==", cwId));
      res.json({ versions: versions.filter((v) => access.staff || APPROVED_VERSION_STATUSES.has(v.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
    }),
  );

  router.get(
    "/curriculum/workspaces/:cwId/objectives",
    asyncHandler(async (req, res) => {
      await readerAccess(deps, req, "objectives.read");
      const { cwId } = parseInput(z.object({ cwId: id }), req.params, "params");
      const q = parseInput(objectivesQuery, req.query, "query");
      let query: FirebaseFirestore.Query = db.collection(C.objectives).where("curriculumWorkspaceId", "==", cwId);
      if (q.status !== "all") query = query.where("status", "==", q.status);
      else query = query.where("status", "in", ["active", "withdrawn", "superseded"]);
      if (q.levelId) query = query.where("levelId", "==", q.levelId);
      let rows = await listDocs<LearningObjective & { order?: number }>(query);
      if (q.trackId) rows = rows.filter((o) => (q.trackId === "none" ? o.trackId === null : o.trackId === q.trackId));
      if (q.strand) rows = rows.filter((o) => o.current?.strand.code === q.strand || o.current?.strand.title === q.strand);
      if (q.q) {
        const needle = q.q.toLowerCase();
        const want = tokens(q.q);
        rows = rows.filter((o) => {
          const hay = `${o.current?.officialCode ?? ""} ${o.current?.officialWording ?? ""} ${o.current?.strand.title ?? ""} ${o.current?.topic ?? ""}`.toLowerCase();
          return hay.includes(needle) || want.every((t) => hay.includes(t));
        });
      }
      rows.sort((a, b) => a.scopeKey.localeCompare(b.scopeKey) || (a.order ?? 0) - (b.order ?? 0));
      const page = rows.slice(q.cursor, q.cursor + q.limit);
      res.json({
        objectives: page.map(({ order: _o, ...o }) => ({ ...o, current: o.current ? { ...o.current, searchTokens: undefined } : null })),
        total: rows.length,
        nextCursor: q.cursor + q.limit < rows.length ? String(q.cursor + q.limit) : null,
      });
    }),
  );

  router.get(
    "/curriculum/objectives/:objectiveId",
    asyncHandler(async (req, res) => {
      const access = await readerAccess(deps, req, "objectives.read");
      const { objectiveId } = parseInput(z.object({ objectiveId: id }), req.params, "params");
      const objective = await getDoc<LearningObjective>(db, C.objectives, objectiveId);
      if (!objective || (!access.staff && objective.status === "pending")) throw notFound("Objective not found");
      const revisions = (await listDocs<ObjectiveRevision>(db.collection(C.revisions).where("objectiveId", "==", objectiveId)))
        .filter((r) => access.staff || !HIDDEN_REVISION_STATUSES.has(r.status))
        .sort((a, b) => b.revisionNumber - a.revisionNumber);
      const versionIds = [...new Set(revisions.map((r) => r.curriculumVersionId))];
      const versions = versionIds.length ? (await db.getAll(...versionIds.map((v) => db.collection(C.versions).doc(v)))).filter((s) => s.exists).map((s) => ({ id: s.id, ...s.data() })) : [];
      let alignments: (ContentAlignment & { packageTitle: string | null })[] = [];
      let supplementary: unknown[] = [];
      if (access.workspace) {
        const wsId = access.workspace.workspace.id;
        const rows = await listDocs<ContentAlignment>(db.collection(C.alignments).where("objectiveId", "==", objectiveId).where("workspaceId", "==", wsId));
        const pkgs = rows.length ? await db.getAll(...rows.map((a) => db.collection(C.packages).doc(a.contentRef.id))) : [];
        const titles = new Map(pkgs.map((p) => [p.id, (p.data()?.title as string | undefined) ?? null]));
        alignments = rows.map((a) => ({ ...a, packageTitle: titles.get(a.contentRef.id) ?? null }));
        supplementary = await listDocs(db.collection(C.supplementary).where("workspaceId", "==", wsId).where("relatedObjectiveIds", "array-contains", objectiveId));
      }
      res.json({ objective: { ...objective, current: objective.current ? { ...objective.current, searchTokens: undefined } : null }, revisions, versions, alignments, supplementary, staff: access.staff });
    }),
  );

  return router;
}
