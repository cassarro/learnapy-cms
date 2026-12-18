import {
  AFFECTED_ALIGNMENT,
  DEFAULT_COVERAGE_REQUIREMENTS,
  type AlignmentStatus,
  type ContentAlignment,
  type CurriculumChange,
  type CurriculumWorkspace,
  type LearningObjective,
  type LearningPackage,
  type PackageKind,
  type PackageStatus,
} from "@learnapy/domain";
import { computeCoverage } from "../coverage/compute.js";
import { emit } from "../events/bus.js";
import { enqueueJob, PermanentJobError } from "../jobs/queue.js";
import { C, chunkedWrites, clean, hashId, nowIso, type EngineContext } from "../store/context.js";
import { EngineConflict, getChangeSet } from "./changes.js";
import { openReviewTask, resolveReviewTask } from "./tasks.js";

const IMPACT: Partial<Record<CurriculumChange["type"], AlignmentStatus | "carry">> = {
  formatting_only: "carry",
  renumbered: "carry",
  moved: "carry",
  modified: "review_required",
  changed_prerequisite: "review_required",
  changed_track: "review_required",
  changed_level: "review_required",
  unresolved: "review_required",
  removed: "outdated",
};

async function linkedWorkspaces(ctx: EngineContext, curriculumWorkspaceId: string): Promise<string[]> {
  const snap = await ctx.db.collection(C.workspaces).where("curriculumWorkspaceIds", "array-contains", curriculumWorkspaceId).get();
  return snap.docs.map((d) => d.id);
}

export async function enqueueCoverage(ctx: EngineContext, workspaceIds: Iterable<string>, curriculumWorkspaceId: string, reason: string): Promise<void> {
  for (const ws of new Set(workspaceIds)) {
    await enqueueJob(ctx, "curriculum.recompute-coverage", `${ws}__${curriculumWorkspaceId}__${reason}`, { workspaceId: ws, curriculumWorkspaceId });
  }
}

/**
 * Job: content.alignment-impact. Marks alignments affected by an applied (or rolled
 * back) change set, opens one review task per affected package, and never modifies
 * published content (docs/CURRICULUM-ENGINE.md §9).
 */
export async function alignmentImpactJob(ctx: EngineContext, payload: { changeSetId: string; mode: "apply" | "rollback" }): Promise<{ affected: number; tasks: number }> {
  const set = await getChangeSet(ctx, payload.changeSetId);
  if (!set?.applied) throw new PermanentJobError("Change set has not been applied");
  const changes = (await ctx.db.collection(C.changeSets).doc(set.id).collection("changes").get()).docs.map((d) => d.data() as CurriculumChange);
  const newRevision = new Map(set.applied.revised.map((r) => [r.objectiveId, r]));
  const now = nowIso(ctx);
  const updates: { ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown>; alignment: ContentAlignment }[] = [];

  if (payload.mode === "apply") {
    for (const c of changes) {
      if (!c.objectiveId || c.decision === "rejected" || (c.linkedChange && !c.after)) continue;
      const impact = c.type === "unresolved" && !c.after ? "outdated" : IMPACT[c.type];
      if (!impact) continue;
      const rows = await ctx.db.collection(C.alignments).where("objectiveId", "==", c.objectiveId).get();
      for (const row of rows.docs) {
        const a = { id: row.id, ...row.data() } as ContentAlignment;
        if (a.status === "not_mapped") continue;
        const rev = newRevision.get(c.objectiveId);
        if (impact === "carry") {
          if (rev) updates.push({ ref: row.ref, data: { revisionId: rev.newRevisionId, statusReason: c.explanation, updatedAt: now }, alignment: a });
        } else {
          updates.push({ ref: row.ref, data: clean({ status: impact, statusReason: c.explanation, ...(rev ? { revisionId: rev.newRevisionId } : {}), updatedAt: now }), alignment: { ...a, status: impact } });
        }
      }
    }
  } else {
    for (const r of set.applied.revised) {
      const rows = await ctx.db.collection(C.alignments).where("objectiveId", "==", r.objectiveId).get();
      for (const row of rows.docs) {
        const a = { id: row.id, ...row.data() } as ContentAlignment;
        if (a.revisionId !== r.newRevisionId) continue;
        updates.push({ ref: row.ref, data: { revisionId: r.previousRevisionId, status: "review_required", statusReason: `Change set ${set.id} was rolled back`, updatedAt: now }, alignment: { ...a, status: "review_required" } });
      }
    }
    for (const id of set.applied.created) {
      const rows = await ctx.db.collection(C.alignments).where("objectiveId", "==", id).get();
      for (const row of rows.docs) updates.push({ ref: row.ref, data: { status: "outdated", statusReason: `Objective withdrawn by rollback of ${set.id}`, updatedAt: now }, alignment: { id: row.id, ...row.data(), status: "outdated" } as ContentAlignment });
    }
    for (const w of set.applied.withdrawn) {
      const rows = await ctx.db.collection(C.alignments).where("objectiveId", "==", w.objectiveId).where("status", "==", "outdated").get();
      for (const row of rows.docs) updates.push({ ref: row.ref, data: { status: "review_required", statusReason: `Objective restored by rollback of ${set.id}`, updatedAt: now }, alignment: { id: row.id, ...row.data(), status: "review_required" } as ContentAlignment });
    }
  }

  await chunkedWrites(ctx.db, updates.map((u) => (b) => b.update(u.ref, u.data)));

  const byPackage = new Map<string, ContentAlignment[]>();
  for (const u of updates) if (AFFECTED_ALIGNMENT.includes(u.alignment.status)) byPackage.set(u.alignment.contentRef.id, [...(byPackage.get(u.alignment.contentRef.id) ?? []), u.alignment]);
  let tasks = 0;
  for (const [packageId, rows] of byPackage) {
    const first = rows[0]!;
    const taskId = `align--${packageId}--${set.id}--${payload.mode}`;
    const pkg = (await ctx.db.collection(C.packages).doc(packageId).get()).data() as LearningPackage | undefined;
    const created = await openReviewTask(ctx, taskId, {
      kind: "alignment_review",
      priority: first.packageStatus === "published" ? "high" : "normal",
      title: `Curriculum changed: review "${pkg?.title ?? packageId}"`,
      detail: `${rows.length} aligned objective(s) changed (${[...new Set(rows.map((r) => r.status))].join(", ")}). Published content keeps serving until this review is resolved.`,
      refs: { changeSetId: set.id, packageId, objectiveId: rows.length === 1 ? first.objectiveId : null },
      organisationId: first.organisationId,
      workspaceId: first.workspaceId,
    });
    if (created) tasks++;
    await emit(ctx, "content.alignment.review_required", taskId, { taskId, packageId, workspaceId: first.workspaceId, changeSetId: set.id, objectives: rows.map((r) => r.objectiveId) });
    if (first.packageStatus === "published") {
      await emit(ctx, "content.regeneration.requested", `${packageId}--${set.id}--${payload.mode}`, { packageId, workspaceId: first.workspaceId, changeSetId: set.id, reason: "curriculum_changed" });
    }
  }

  const affectedWs = updates.map((u) => u.alignment.workspaceId);
  await enqueueCoverage(ctx, [...affectedWs, ...(await linkedWorkspaces(ctx, set.curriculumWorkspaceId))], set.curriculumWorkspaceId, `${set.id}-${payload.mode}`);
  return { affected: updates.length, tasks };
}

/** Job: curriculum.recompute-coverage. */
export async function recomputeCoverageJob(ctx: EngineContext, payload: { workspaceId: string; curriculumWorkspaceId: string }): Promise<{ rows: number }> {
  const { workspaceId, curriculumWorkspaceId } = payload;
  const cwSnap = await ctx.db.collection(C.curriculumWorkspaces).doc(curriculumWorkspaceId).get();
  const cw = cwSnap.data() as CurriculumWorkspace | undefined;
  const [objectives, alignments, packages, tasks] = await Promise.all([
    ctx.db.collection(C.objectives).where("curriculumWorkspaceId", "==", curriculumWorkspaceId).where("status", "==", "active").select("levelId", "trackId").get(),
    ctx.db.collection(C.alignments).where("workspaceId", "==", workspaceId).get(),
    ctx.db.collection(C.packages).where("workspaceId", "==", workspaceId).where("curriculumWorkspaceId", "==", curriculumWorkspaceId).get(),
    ctx.db.collection(C.reviewTasks).where("workspaceId", "==", workspaceId).where("kind", "==", "alignment_review").where("status", "==", "open").get(),
  ]);
  const objectiveIds = new Set(objectives.docs.map((d) => d.id));
  const rows = computeCoverage({
    objectives: objectives.docs.map((d) => ({ id: d.id, levelId: d.data().levelId, trackId: d.data().trackId ?? null })),
    alignments: alignments.docs.map((d) => d.data() as ContentAlignment).filter((a) => objectiveIds.has(a.objectiveId)),
    packages: packages.docs.map((d) => ({ id: d.id, levelId: d.data().levelId, trackId: d.data().trackId ?? null })),
    openReviewPackageIds: tasks.docs.map((d) => d.data().refs?.packageId).filter(Boolean),
    requirements: cw?.coverageRequirements ?? DEFAULT_COVERAGE_REQUIREMENTS,
  });
  const computedAt = nowIso(ctx);
  await ctx.db.collection(C.coverage).doc(`${workspaceId}__${curriculumWorkspaceId}`).set(clean({ workspaceId, curriculumWorkspaceId, rows, computedAt }));
  await emit(ctx, "curriculum.coverage.updated", `${workspaceId}__${curriculumWorkspaceId}__${hashId(JSON.stringify(rows))}`, { workspaceId, curriculumWorkspaceId, computedAt });
  return { rows: rows.length };
}

// ---------------------------------------------------------------------------
// Organisation-side operations used by the API
// ---------------------------------------------------------------------------

export interface OrgScope {
  organisationId: string;
  workspaceId: string;
  curriculumWorkspaceIds: string[];
}

export async function createPackage(ctx: EngineContext, scope: OrgScope, input: { title: string; kind: PackageKind; curriculumWorkspaceId: string; levelId: string; trackId: string | null }, actor: string): Promise<LearningPackage> {
  if (!scope.curriculumWorkspaceIds.includes(input.curriculumWorkspaceId)) throw new EngineConflict("CONFLICT", "This workspace has not selected that curriculum");
  const ref = ctx.db.collection(C.packages).doc();
  const now = nowIso(ctx);
  const pkg: Omit<LearningPackage, "id"> = { organisationId: scope.organisationId, workspaceId: scope.workspaceId, ...input, status: "draft", version: 1, ownerUid: actor, createdAt: now, updatedAt: now };
  await ref.set(clean(pkg));
  return { id: ref.id, ...pkg };
}

async function loadPackage(ctx: EngineContext, scope: OrgScope, packageId: string): Promise<{ ref: FirebaseFirestore.DocumentReference; pkg: LearningPackage }> {
  const ref = ctx.db.collection(C.packages).doc(packageId);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.workspaceId !== scope.workspaceId) throw new EngineConflict("NOT_FOUND", "Learning package not found");
  return { ref, pkg: { id: snap.id, ...snap.data() } as LearningPackage };
}

export async function setPackageStatus(ctx: EngineContext, scope: OrgScope, packageId: string, status: PackageStatus): Promise<LearningPackage> {
  const { ref, pkg } = await loadPackage(ctx, scope, packageId);
  const now = nowIso(ctx);
  const version = status === "published" && pkg.status !== "published" ? pkg.version + 1 : pkg.version;
  await ref.update({ status, version, updatedAt: now });
  const rows = await ctx.db.collection(C.alignments).where("workspaceId", "==", scope.workspaceId).where("contentRef.id", "==", packageId).get();
  await chunkedWrites(ctx.db, rows.docs.map((d) => (b) => b.update(d.ref, { packageStatus: status, "contentRef.version": version, updatedAt: now })));
  await enqueueCoverage(ctx, [scope.workspaceId], pkg.curriculumWorkspaceId, `pkg-${packageId}-${status}-${now}`);
  return { ...pkg, status, version, updatedAt: now };
}

/** Replaces a package's alignments. Every objective must be active and belong to the package's curriculum. */
export async function setPackageAlignments(ctx: EngineContext, scope: OrgScope, packageId: string, input: { objectiveId: string; strength: "full" | "partial" }[]): Promise<ContentAlignment[]> {
  const { pkg } = await loadPackage(ctx, scope, packageId);
  const ids = [...new Set(input.map((i) => i.objectiveId))];
  const objs = ids.length ? await ctx.db.getAll(...ids.map((id) => ctx.db.collection(C.objectives).doc(id))) : [];
  for (const o of objs) {
    const d = o.data() as LearningObjective | undefined;
    if (!d || d.status !== "active" || d.curriculumWorkspaceId !== pkg.curriculumWorkspaceId) throw new EngineConflict("CONFLICT", `Objective ${o.id} is not an active objective of this package's curriculum`);
  }
  const byId = new Map(objs.map((o) => [o.id, o.data() as LearningObjective]));
  const now = nowIso(ctx);
  const existing = await ctx.db.collection(C.alignments).where("workspaceId", "==", scope.workspaceId).where("contentRef.id", "==", packageId).get();
  const keep = new Set(ids.map((id) => `al-${packageId}--${id}`));
  const result: ContentAlignment[] = [];
  const writes: ((b: FirebaseFirestore.WriteBatch) => void)[] = existing.docs.filter((d) => !keep.has(d.id)).map((d) => (b) => b.delete(d.ref));
  for (const i of input) {
    const id = `al-${packageId}--${i.objectiveId}`;
    const prev = existing.docs.find((d) => d.id === id)?.data() as ContentAlignment | undefined;
    const a: ContentAlignment = {
      id,
      organisationId: scope.organisationId,
      workspaceId: scope.workspaceId,
      contentRef: { type: pkg.kind, id: packageId, version: pkg.version },
      packageStatus: pkg.status,
      objectiveId: i.objectiveId,
      revisionId: byId.get(i.objectiveId)!.currentRevisionId!,
      strength: i.strength,
      status: i.strength === "full" ? "aligned" : "partially_aligned",
      statusReason: null,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    const { id: _id, ...doc } = a;
    writes.push((b) => b.set(ctx.db.collection(C.alignments).doc(id), clean(doc)));
    result.push(a);
  }
  await chunkedWrites(ctx.db, writes);
  await enqueueCoverage(ctx, [scope.workspaceId], pkg.curriculumWorkspaceId, `align-${packageId}-${now}`);
  return result;
}

/** Resolves an alignment review: confirm against the current revision, mark partial, or unmap. */
export async function resolveAlignmentReview(ctx: EngineContext, scope: OrgScope, taskId: string, resolution: "confirm" | "partial" | "unmap", actor: string): Promise<void> {
  const taskSnap = await ctx.db.collection(C.reviewTasks).doc(taskId).get();
  const task = taskSnap.data();
  if (!task || task.kind !== "alignment_review" || task.workspaceId !== scope.workspaceId) throw new EngineConflict("NOT_FOUND", "Review task not found");
  if (task.status !== "open") throw new EngineConflict("CONFLICT", `Review task is ${task.status}`);
  const packageId = task.refs.packageId as string;
  const { pkg } = await loadPackage(ctx, scope, packageId);
  const rows = await ctx.db.collection(C.alignments).where("workspaceId", "==", scope.workspaceId).where("contentRef.id", "==", packageId).get();
  const now = nowIso(ctx);
  const writes: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  for (const row of rows.docs) {
    const a = row.data() as ContentAlignment;
    if (!AFFECTED_ALIGNMENT.includes(a.status)) continue;
    const obj = (await ctx.db.collection(C.objectives).doc(a.objectiveId).get()).data() as LearningObjective | undefined;
    if (resolution === "unmap" || !obj || obj.status !== "active") {
      writes.push((b) => b.update(row.ref, { status: "not_mapped", statusReason: `Unmapped by ${actor}`, updatedAt: now }));
    } else {
      const partial = resolution === "partial";
      writes.push((b) => b.update(row.ref, { status: partial ? "partially_aligned" : "aligned", strength: partial ? "partial" : "full", revisionId: obj.currentRevisionId, statusReason: `Re-confirmed by ${actor}`, updatedAt: now }));
    }
  }
  await chunkedWrites(ctx.db, writes);
  await resolveReviewTask(ctx, taskId, actor);
  await enqueueCoverage(ctx, [scope.workspaceId], pkg.curriculumWorkspaceId, `review-${taskId}`);
}
