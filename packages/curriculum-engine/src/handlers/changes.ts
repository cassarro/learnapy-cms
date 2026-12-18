import {
  NON_MATERIAL_CHANGES,
  scopeKey as makeScopeKey,
  type ChangeSet,
  type ChangeSnapshot,
  type CurriculumChange,
  type CurriculumDocument,
  type CurriculumVersion,
  type CurriculumWorkspace,
  type DocumentVersion,
  type ExtractionRun,
  type LearningObjective,
  type ObjectiveRevision,
  type ProgressPolicy,
} from "@learnapy/domain";
import { compareScope, matchAcrossScopes, summarise, type ChangeDraft, type CurrentObjective } from "../diff/compare.js";
import { emit } from "../events/bus.js";
import { enqueueJob, PermanentJobError } from "../jobs/queue.js";
import { C, chunkedWrites, clean, hashId, nowIso, type EngineContext } from "../store/context.js";
import { searchTokens } from "../text/normalize.js";
import { loadRunItems } from "./extract.js";
import { openReviewTask, resolveReviewTask } from "./tasks.js";

export class EngineConflict extends Error {
  constructor(
    readonly code: "CONFLICT" | "UNRESOLVED_CHANGES" | "NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "EngineConflict";
  }
}

const reviewTaskId = (changeSetId: string) => `review--${changeSetId}`;

export function snapshotFromRevision(r: ObjectiveRevision): ChangeSnapshot {
  return {
    officialCode: r.officialCode,
    strand: r.strand,
    topic: r.topic,
    officialWording: r.officialWording,
    levelId: r.levelId,
    trackId: r.trackId,
    prerequisites: r.prerequisites,
    sourceRef: r.sourceRef,
    revisionId: r.id,
    confidence: r.extraction.confidence,
  };
}

export async function currentObjectives(ctx: EngineContext, scope: string): Promise<CurrentObjective[]> {
  const objs = await ctx.db.collection(C.objectives).where("scopeKey", "==", scope).where("status", "==", "active").get();
  const revIds = objs.docs.map((d) => d.data().currentRevisionId as string).filter(Boolean);
  const revs = revIds.length ? await ctx.db.getAll(...revIds.map((id) => ctx.db.collection(C.revisions).doc(id))) : [];
  const byId = new Map(revs.filter((r) => r.exists).map((r) => [r.id, { id: r.id, ...r.data() } as ObjectiveRevision]));
  return objs.docs
    .map((d) => {
      const rev = byId.get(d.data().currentRevisionId);
      return rev ? { objectiveId: d.id, snapshot: snapshotFromRevision(rev) } : null;
    })
    .filter((x): x is CurrentObjective => x !== null)
    .sort((a, b) => (a.snapshot.sourceRef.page ?? 0) - (b.snapshot.sourceRef.page ?? 0));
}

async function loadChanges(ctx: EngineContext, changeSetId: string): Promise<CurriculumChange[]> {
  const snap = await ctx.db.collection(C.changeSets).doc(changeSetId).collection("changes").orderBy("index").get();
  return snap.docs.map((d) => d.data() as CurriculumChange);
}

export async function getChangeSet(ctx: EngineContext, id: string): Promise<(ChangeSet & { applied?: AppliedRecord }) | null> {
  const snap = await ctx.db.collection(C.changeSets).doc(id).get();
  return snap.exists ? ({ id: snap.id, ...snap.data() } as ChangeSet & { applied?: AppliedRecord }) : null;
}

const toChange = (d: ChangeDraft, index: number): CurriculumChange => ({ index, ...d, decision: "pending", linkedChange: null });

/** Job: curriculum.build-change-set. Compares a successful extraction with the scope's current revisions. */
export async function buildChangeSetJob(ctx: EngineContext, payload: { versionId: string }): Promise<{ changeSetId: string; material: boolean; summary: Record<string, number> } | { skipped: string }> {
  const changeSetId = `cs-${payload.versionId}`;
  const existing = await getChangeSet(ctx, changeSetId);
  if (existing) return { changeSetId, material: existing.material, summary: existing.summary };

  const vSnap = await ctx.db.collection(C.documentVersions).doc(payload.versionId).get();
  if (!vSnap.exists) throw new PermanentJobError(`Version ${payload.versionId} not found`);
  const version = { id: vSnap.id, ...vSnap.data() } as DocumentVersion;
  if (version.extractionStatus !== "succeeded" || !version.extractionRunId) return { skipped: "extraction not successful" };
  const doc = (await ctx.db.collection(C.documents).doc(version.documentId).get()).data() as CurriculumDocument;
  const run = (await ctx.db.collection(C.extractionRuns).doc(version.extractionRunId).get()).data() as ExtractionRun;
  const cls = doc.classification;
  if (!cls.curriculumWorkspaceId || !cls.levelId) return { skipped: "classification unresolved" };
  const scope = makeScopeKey(cls.curriculumWorkspaceId, cls.levelId, cls.trackId);
  const items = await loadRunItems(ctx, version.extractionRunId);

  const candidates: ChangeSnapshot[] = items.map((it) => ({
    officialCode: it.officialCode,
    strand: it.strand,
    topic: it.topic,
    officialWording: it.officialWording,
    levelId: cls.levelId,
    trackId: cls.trackId,
    prerequisites: it.prerequisites,
    sourceRef: { documentId: version.documentId, documentVersionId: version.id, url: doc.url, page: it.sourceRef.page, section: it.sourceRef.section },
    revisionId: null,
    confidence: it.confidence,
  }));
  const current = await currentObjectives(ctx, scope);
  const changes = compareScope(current, candidates).map(toChange);

  // Cross-scope moves against other pending change sets of the same curriculum.
  const siblings = await ctx.db.collection(C.changeSets).where("curriculumWorkspaceId", "==", cls.curriculumWorkspaceId).where("status", "==", "pending_review").get();
  const siblingUpdates: { setId: string; change: CurriculumChange }[] = [];
  for (const s of siblings.docs) {
    const other = s.data() as ChangeSet;
    if (other.scopeKey === scope) continue;
    const otherChanges = await loadChanges(ctx, s.id);
    const kind = other.levelId !== cls.levelId ? "changed_level" : "changed_track";
    const pairUp = (ours: CurriculumChange[], theirs: CurriculumChange[], oursAreNew: boolean) => {
      const news = oursAreNew ? ours : theirs;
      const removed = oursAreNew ? theirs : ours;
      for (const m of matchAcrossScopes(news.map((c) => c.after!), removed.map((c) => c.before!))) {
        const n = news[m.newIndex]!;
        const r = removed[m.removedIndex]!;
        const nScope = oursAreNew ? scope : other.scopeKey;
        const rScope = oursAreNew ? other.scopeKey : scope;
        const nSet = oursAreNew ? changeSetId : s.id;
        const rSet = oursAreNew ? s.id : changeSetId;
        Object.assign(n, { type: kind, objectiveId: r.objectiveId, before: r.before, similarity: m.similarity, progressPolicy: "retain", explanation: `Moved here from ${rScope} (similarity ${m.similarity.toFixed(2)})`, linkedChange: { changeSetId: rSet, index: r.index, scopeKey: rScope } });
        Object.assign(r, { type: kind, similarity: m.similarity, progressPolicy: "retain", explanation: `Moved to ${nScope}; applied by that change set`, linkedChange: { changeSetId: nSet, index: n.index, scopeKey: nScope } });
        siblingUpdates.push({ setId: s.id, change: oursAreNew ? r : n });
      }
    };
    pairUp(changes.filter((c) => c.type === "new"), otherChanges.filter((c) => c.type === "removed" && !c.linkedChange), true);
    pairUp(changes.filter((c) => c.type === "removed" && !c.linkedChange), otherChanges.filter((c) => c.type === "new" && !c.linkedChange), false);
  }

  const summary = summarise(changes);
  const material = changes.some((c) => !NON_MATERIAL_CHANGES.includes(c.type));
  const now = nowIso(ctx);
  const baseVersion = await ctx.db.collection(C.versions).where("scopeKey", "==", scope).where("status", "==", "current").limit(1).get();
  const candidateVersionId = `cv-${payload.versionId}`;
  const runMeta = (await ctx.db.collection(C.extractionRuns).doc(version.extractionRunId).get()).data()?.documentMeta as { academicYear?: string | null } | undefined;
  const cv: Omit<CurriculumVersion, "id"> = {
    curriculumWorkspaceId: cls.curriculumWorkspaceId,
    levelId: cls.levelId,
    trackId: cls.trackId,
    scopeKey: scope,
    label: doc.title,
    academicYear: cls.academicYear ?? runMeta?.academicYear ?? null,
    documentId: version.documentId,
    documentVersionId: version.id,
    extractionRunId: version.extractionRunId,
    changeSetId,
    status: "candidate",
    effectiveFrom: null,
    effectiveTo: null,
    supersedesVersionId: baseVersion.docs[0]?.id ?? null,
    objectiveCount: candidates.length,
    createdAt: now,
    approvedBy: null,
    approvedAt: null,
  };
  const set: Omit<ChangeSet, "id"> = {
    scopeKey: scope,
    curriculumWorkspaceId: cls.curriculumWorkspaceId,
    levelId: cls.levelId,
    trackId: cls.trackId,
    baseVersionId: baseVersion.docs[0]?.id ?? null,
    candidateVersionId,
    documentId: version.documentId,
    documentVersionId: version.id,
    status: material ? "pending_review" : "auto_applied",
    summary,
    material,
    createdAt: now,
    decidedAt: null,
    decidedBy: null,
    decisionReason: null,
    effectiveFrom: null,
    appliedAt: null,
  };

  // Older pending reviews for this scope are superseded by the newer document.
  const stale = await ctx.db.collection(C.changeSets).where("scopeKey", "==", scope).where("status", "==", "pending_review").get();
  for (const s of stale.docs) {
    await s.ref.update({ status: "rejected", decidedAt: now, decidedBy: "system", decisionReason: `Superseded by newer document version ${version.id}` });
    await ctx.db.collection(C.versions).doc((s.data() as ChangeSet).candidateVersionId).update({ status: "rejected" });
    await resolveReviewTask(ctx, reviewTaskId(s.id), "system", "dismissed");
  }

  const setRef = ctx.db.collection(C.changeSets).doc(changeSetId);
  await chunkedWrites(ctx.db, [
    (b) => b.set(ctx.db.collection(C.versions).doc(candidateVersionId), clean(cv)),
    ...changes.map((c) => (b: FirebaseFirestore.WriteBatch) => b.set(setRef.collection("changes").doc(String(c.index).padStart(5, "0")), clean(c))),
    ...siblingUpdates.map((u) => (b: FirebaseFirestore.WriteBatch) => b.set(ctx.db.collection(C.changeSets).doc(u.setId).collection("changes").doc(String(u.change.index).padStart(5, "0")), clean(u.change))),
  ]);
  for (const setId of new Set(siblingUpdates.map((u) => u.setId))) {
    await ctx.db.collection(C.changeSets).doc(setId).update({ summary: summarise(await loadChanges(ctx, setId)) });
  }
  await setRef.set(clean(set));

  if (!material) {
    await applyChanges(ctx, changeSetId, "system");
  } else {
    await openReviewTask(ctx, reviewTaskId(changeSetId), {
      kind: "change_set_review",
      priority: summary["removed"] || summary["unresolved"] ? "high" : "normal",
      title: `Review curriculum changes: ${doc.title}`,
      detail: Object.entries(summary)
        .map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`)
        .join(", "),
      refs: { changeSetId, documentId: version.documentId },
    });
    await emit(ctx, "curriculum.objective.revision_detected", changeSetId, { changeSetId, scopeKey: scope, summary });
  }
  return { changeSetId, material, summary };
}

export interface ApproveInput {
  effectiveFrom?: string | null;
  decisions?: Record<string, { decision: "accepted" | "rejected"; progressPolicy?: ProgressPolicy }>;
  reason?: string | null;
}

/** Records a reviewer's approval. Unresolved changes must be explicitly decided first. */
export async function approveChangeSet(ctx: EngineContext, changeSetId: string, actor: string, input: ApproveInput): Promise<{ jobId: string; status: "applying" | "scheduled" }> {
  const set = await getChangeSet(ctx, changeSetId);
  if (!set) throw new EngineConflict("NOT_FOUND", "Change set not found");
  if (set.status !== "pending_review") throw new EngineConflict("CONFLICT", `Change set is ${set.status}`);
  const changes = await loadChanges(ctx, changeSetId);
  const decided = changes.map((c) => {
    const d = input.decisions?.[String(c.index)];
    return d ? { ...c, decision: d.decision, progressPolicy: d.progressPolicy ?? c.progressPolicy } : c;
  });
  const open = decided.filter((c) => c.type === "unresolved" && c.decision === "pending");
  if (open.length) throw new EngineConflict("UNRESOLVED_CHANGES", `${open.length} unresolved change(s) must be accepted or rejected before approval`);
  const linkedPending = decided.filter((c) => c.linkedChange && c.after && c.decision !== "rejected");
  for (const c of linkedPending) {
    const other = await getChangeSet(ctx, c.linkedChange!.changeSetId);
    if (other && other.status === "rejected") c.linkedChange = null;
  }
  const effectiveFrom = input.effectiveFrom ?? null;
  const now = nowIso(ctx);
  const setRef = ctx.db.collection(C.changeSets).doc(changeSetId);
  await chunkedWrites(ctx.db, [
    ...decided.map((c) => (b: FirebaseFirestore.WriteBatch) => b.set(setRef.collection("changes").doc(String(c.index).padStart(5, "0")), clean({ ...c, decision: c.decision === "pending" ? "accepted" : c.decision }))),
  ]);
  await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get(setRef);
    if (snap.data()?.status !== "pending_review") throw new EngineConflict("CONFLICT", `Change set is ${snap.data()?.status}`);
    tx.update(setRef, clean({ status: "approved", decidedAt: now, decidedBy: actor, decisionReason: input.reason ?? null, effectiveFrom }));
  });
  const jobId = await enqueueJob(ctx, "curriculum.apply-change-set", changeSetId, { changeSetId, actor });
  return { jobId, status: effectiveFrom && effectiveFrom > now ? "scheduled" : "applying" };
}

export async function rejectChangeSet(ctx: EngineContext, changeSetId: string, actor: string, reason: string): Promise<void> {
  const setRef = ctx.db.collection(C.changeSets).doc(changeSetId);
  await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get(setRef);
    if (!snap.exists) throw new EngineConflict("NOT_FOUND", "Change set not found");
    if (snap.data()?.status !== "pending_review") throw new EngineConflict("CONFLICT", `Change set is ${snap.data()?.status}`);
    tx.update(setRef, { status: "rejected", decidedAt: nowIso(ctx), decidedBy: actor, decisionReason: reason });
    tx.update(ctx.db.collection(C.versions).doc(snap.data()!.candidateVersionId), { status: "rejected" });
  });
  await resolveReviewTask(ctx, reviewTaskId(changeSetId), actor);
}

interface AppliedRecord {
  created: string[];
  revised: { objectiveId: string; previousRevisionId: string; newRevisionId: string; previousScope: { levelId: string; trackId: string | null; scopeKey: string } }[];
  withdrawn: { objectiveId: string; previousStatus: string }[];
  previousVersionId: string | null;
}

/** Job: curriculum.apply-change-set. Future-dated approvals only mark the version `future`. */
export async function applyChangeSetJob(ctx: EngineContext, payload: { changeSetId: string; actor?: string }): Promise<{ status: string }> {
  const set = await getChangeSet(ctx, payload.changeSetId);
  if (!set) throw new PermanentJobError("Change set not found");
  if (set.appliedAt) return { status: "already_applied" };
  if (set.status !== "approved") return { status: `skipped_${set.status}` };
  if (set.effectiveFrom && set.effectiveFrom > nowIso(ctx)) {
    await ctx.db.collection(C.versions).doc(set.candidateVersionId).update({ status: "future", effectiveFrom: set.effectiveFrom, approvedBy: set.decidedBy, approvedAt: set.decidedAt });
    await resolveReviewTask(ctx, reviewTaskId(set.id), set.decidedBy ?? "system");
    return { status: "scheduled" };
  }
  await applyChanges(ctx, set.id, set.decidedBy ?? payload.actor ?? "system");
  return { status: "applied" };
}

function effectiveType(c: CurriculumChange): CurriculumChange["type"] | null {
  if (c.type !== "unresolved") return c.type;
  if (c.after && c.objectiveId) return "modified";
  if (c.after) return "new";
  if (c.objectiveId) return "removed";
  return null;
}

/** Makes an approved (or auto-applied) change set current. Idempotent via `appliedAt`. */
export async function applyChanges(ctx: EngineContext, changeSetId: string, actor: string): Promise<void> {
  const set = await getChangeSet(ctx, changeSetId);
  if (!set || set.appliedAt) return;
  const auto = set.status === "auto_applied";
  const changes = await loadChanges(ctx, changeSetId);
  const cw = (await ctx.db.collection(C.curriculumWorkspaces).doc(set.curriculumWorkspaceId).get()).data() as CurriculumWorkspace;
  const cvRef = ctx.db.collection(C.versions).doc(set.candidateVersionId);
  const cv = (await cvRef.get()).data() as CurriculumVersion;
  const extraction = cv.extractionRunId ? ((await ctx.db.collection(C.extractionRuns).doc(cv.extractionRunId).get()).data() as ExtractionRun | undefined) : undefined;
  const now = nowIso(ctx);
  const writes: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  const applied: AppliedRecord = { created: [], revised: [], withdrawn: [], previousVersionId: null };
  const createdEvents: string[] = [];

  const revisionDoc = (objectiveId: string, n: number, c: CurriculumChange, type: CurriculumChange["type"]): Omit<ObjectiveRevision, "id"> => {
    const a = c.after!;
    return {
      objectiveId,
      revisionNumber: n,
      curriculumVersionId: set.candidateVersionId,
      changeSetId,
      changeType: type,
      status: "current",
      officialCode: a.officialCode,
      strand: a.strand,
      topic: a.topic,
      officialWording: a.officialWording,
      simplifiedWording: null,
      language: cw.language,
      levelId: a.levelId ?? set.levelId,
      trackId: a.trackId,
      prerequisites: a.prerequisites,
      assessmentExpectations: null,
      sourceRef: a.sourceRef,
      extraction: { runId: cv.extractionRunId, provider: extraction?.provider ?? "unknown", model: extraction?.model ?? "unknown", schemaVersion: extraction?.schemaVersion ?? "unknown", confidence: a.confidence ?? 0, processedAt: extraction?.finishedAt ?? now },
      sourceVerified: Boolean(a.sourceRef.documentVersionId),
      extractionVerified: !auto,
      createdAt: now,
      approvedAt: now,
      approvedBy: actor,
    };
  };
  const summaryOf = (c: CurriculumChange) => ({
    officialCode: c.after!.officialCode,
    strand: c.after!.strand,
    topic: c.after!.topic,
    officialWording: c.after!.officialWording,
    language: cw.language,
    searchTokens: searchTokens(c.after!.officialCode, c.after!.officialWording, c.after!.strand.title, c.after!.topic),
  });

  for (const c of changes) {
    if (c.decision === "rejected") continue;
    const type = effectiveType(c);
    if (!type || type === "unchanged") continue;
    if (type === "new") {
      const objectiveId = `lo-${hashId(changeSetId, String(c.index))}`;
      const revisionId = `${objectiveId}--r1`;
      const a = c.after!;
      const objective: Omit<LearningObjective, "id"> & Record<string, unknown> = {
        curriculumWorkspaceId: set.curriculumWorkspaceId,
        jurisdictionId: cw.jurisdictionId,
        frameworkId: cw.frameworkId,
        subjectId: cw.subjectId,
        stageId: cw.stageId,
        levelId: a.levelId ?? set.levelId,
        trackId: a.trackId,
        scopeKey: makeScopeKey(set.curriculumWorkspaceId, a.levelId ?? set.levelId, a.trackId),
        status: "active",
        currentRevisionId: revisionId,
        pendingRevisionId: null,
        current: summaryOf(c),
        supersededBy: [],
        createdAt: now,
        updatedAt: now,
        revisionCount: 1,
        order: c.index,
      };
      writes.push((b) => b.set(ctx.db.collection(C.objectives).doc(objectiveId), clean(objective)));
      writes.push((b) => b.set(ctx.db.collection(C.revisions).doc(revisionId), clean(revisionDoc(objectiveId, 1, c, "new"))));
      applied.created.push(objectiveId);
      createdEvents.push(objectiveId);
      continue;
    }
    if (!c.objectiveId) continue;
    const objRef = ctx.db.collection(C.objectives).doc(c.objectiveId);
    const obj = (await objRef.get()).data() as (LearningObjective & { revisionCount?: number }) | undefined;
    if (!obj) continue;
    if (!c.after) {
      if (c.linkedChange) continue;
      writes.push((b) => b.update(objRef, { status: "withdrawn", updatedAt: now }));
      if (obj.currentRevisionId) writes.push((b) => b.update(ctx.db.collection(C.revisions).doc(obj.currentRevisionId!), { status: "superseded" }));
      applied.withdrawn.push({ objectiveId: c.objectiveId, previousStatus: obj.status });
      continue;
    }
    const n = (obj.revisionCount ?? 1) + 1;
    const revisionId = `${c.objectiveId}--r${n}`;
    const levelId = c.after.levelId ?? set.levelId;
    writes.push((b) => b.set(ctx.db.collection(C.revisions).doc(revisionId), clean(revisionDoc(c.objectiveId!, n, c, type))));
    if (obj.currentRevisionId) writes.push((b) => b.update(ctx.db.collection(C.revisions).doc(obj.currentRevisionId!), { status: "superseded" }));
    writes.push((b) =>
      b.update(
        objRef,
        clean({ currentRevisionId: revisionId, current: summaryOf(c), levelId, trackId: c.after!.trackId, scopeKey: makeScopeKey(set.curriculumWorkspaceId, levelId, c.after!.trackId), status: "active", revisionCount: n, order: c.index, updatedAt: now }),
      ),
    );
    applied.revised.push({ objectiveId: c.objectiveId, previousRevisionId: obj.currentRevisionId ?? "", newRevisionId: revisionId, previousScope: { levelId: obj.levelId, trackId: obj.trackId, scopeKey: obj.scopeKey } });
  }
  // Objectives whose wording is unchanged keep their revision; refresh display order only.
  for (const c of changes) {
    if (c.type === "unchanged" && c.objectiveId) writes.push((b) => b.update(ctx.db.collection(C.objectives).doc(c.objectiveId!), { order: c.index }));
  }

  const prev = await ctx.db.collection(C.versions).where("scopeKey", "==", set.scopeKey).where("status", "==", "current").get();
  for (const p of prev.docs) {
    if (p.id === set.candidateVersionId) continue;
    applied.previousVersionId = p.id;
    writes.push((b) => b.update(p.ref, { status: "superseded", effectiveTo: now }));
  }
  await chunkedWrites(ctx.db, writes);

  const active = await ctx.db.collection(C.objectives).where("scopeKey", "==", set.scopeKey).where("status", "==", "active").count().get();
  await cvRef.update(clean({ status: "current", effectiveFrom: set.effectiveFrom ?? now, approvedBy: actor, approvedAt: set.decidedAt ?? now, objectiveCount: active.data().count, supersedesVersionId: applied.previousVersionId }));
  await ctx.db.collection(C.changeSets).doc(changeSetId).update(clean({ appliedAt: now, applied }));
  await resolveReviewTask(ctx, reviewTaskId(changeSetId), actor);

  for (const id of createdEvents) await emit(ctx, "curriculum.objective.created", id, { objectiveId: id, changeSetId });
  for (const w of applied.withdrawn) await emit(ctx, "curriculum.objective.superseded", `${w.objectiveId}--${changeSetId}`, { objectiveId: w.objectiveId, changeSetId, reason: "removed" });
  await emit(ctx, "curriculum.objective.revision_approved", `${changeSetId}--apply`, { changeSetId, mode: "apply", scopeKey: set.scopeKey, created: applied.created.length, revised: applied.revised.length, withdrawn: applied.withdrawn.length });
}

/** Restores the previous version of a scope. Only the most recently applied change set can be rolled back. */
export async function rollbackChangeSet(ctx: EngineContext, changeSetId: string, actor: string, reason: string): Promise<void> {
  const set = await getChangeSet(ctx, changeSetId);
  if (!set) throw new EngineConflict("NOT_FOUND", "Change set not found");
  if (!set.appliedAt || !set.applied || (set.status !== "approved" && set.status !== "auto_applied")) throw new EngineConflict("CONFLICT", "Only applied change sets can be rolled back");
  const cv = (await ctx.db.collection(C.versions).doc(set.candidateVersionId).get()).data() as CurriculumVersion;
  if (cv.status !== "current") throw new EngineConflict("CONFLICT", "Only the current version of a scope can be rolled back");
  const now = nowIso(ctx);
  const writes: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  for (const id of set.applied.created) {
    writes.push((b) => b.update(ctx.db.collection(C.objectives).doc(id), { status: "withdrawn", updatedAt: now, rolledBackBy: changeSetId }));
    writes.push((b) => b.update(ctx.db.collection(C.revisions).doc(`${id}--r1`), { status: "rolled_back" }));
  }
  for (const r of set.applied.revised) {
    const prev = (await ctx.db.collection(C.revisions).doc(r.previousRevisionId).get()).data() as ObjectiveRevision | undefined;
    writes.push((b) => b.update(ctx.db.collection(C.revisions).doc(r.newRevisionId), { status: "rolled_back" }));
    if (prev) {
      writes.push((b) => b.update(ctx.db.collection(C.revisions).doc(r.previousRevisionId), { status: "current" }));
      writes.push((b) =>
        b.update(
          ctx.db.collection(C.objectives).doc(r.objectiveId),
          clean({
            currentRevisionId: r.previousRevisionId,
            current: { officialCode: prev.officialCode, strand: prev.strand, topic: prev.topic, officialWording: prev.officialWording, language: prev.language, searchTokens: searchTokens(prev.officialCode, prev.officialWording, prev.strand.title, prev.topic) },
            levelId: r.previousScope.levelId,
            trackId: r.previousScope.trackId,
            scopeKey: r.previousScope.scopeKey,
            status: "active",
            updatedAt: now,
          }),
        ),
      );
    }
  }
  for (const w of set.applied.withdrawn) {
    writes.push((b) => b.update(ctx.db.collection(C.objectives).doc(w.objectiveId), { status: w.previousStatus, updatedAt: now }));
  }
  writes.push((b) => b.update(ctx.db.collection(C.versions).doc(set.candidateVersionId), { status: "rolled_back", effectiveTo: now }));
  if (set.applied.previousVersionId) writes.push((b) => b.update(ctx.db.collection(C.versions).doc(set.applied!.previousVersionId!), { status: "current", effectiveTo: null }));
  writes.push((b) => b.update(ctx.db.collection(C.changeSets).doc(changeSetId), { status: "rolled_back", decidedAt: now, decidedBy: actor, decisionReason: reason }));
  await chunkedWrites(ctx.db, writes);
  // Withdrawn objectives whose rollback restored them need their revisions current again.
  for (const w of set.applied.withdrawn) {
    const o = (await ctx.db.collection(C.objectives).doc(w.objectiveId).get()).data();
    if (o?.currentRevisionId) await ctx.db.collection(C.revisions).doc(o.currentRevisionId).update({ status: "current" });
  }
  await emit(ctx, "curriculum.objective.revision_approved", `${changeSetId}--rollback`, { changeSetId, mode: "rollback", scopeKey: set.scopeKey });
}

/** Job: curriculum.promote-due-versions. Applies approved future versions whose date has arrived. */
export async function promoteDueVersionsJob(ctx: EngineContext): Promise<{ promoted: string[] }> {
  const due = await ctx.db.collection(C.versions).where("status", "==", "future").where("effectiveFrom", "<=", nowIso(ctx)).limit(20).get();
  const promoted: string[] = [];
  for (const v of due.docs) {
    const csId = (v.data() as CurriculumVersion).changeSetId;
    if (!csId) continue;
    const set = await getChangeSet(ctx, csId);
    await applyChanges(ctx, csId, set?.decidedBy ?? "system");
    promoted.push(v.id);
  }
  return { promoted };
}
