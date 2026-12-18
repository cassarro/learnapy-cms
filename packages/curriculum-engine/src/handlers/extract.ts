import { FieldValue } from "firebase-admin/firestore";
import type { CurriculumDocument, DocumentVersion, ExtractedObjective, ExtractionRun } from "@learnapy/domain";
import { emit } from "../events/bus.js";
import { extractionCacheKey, runExtraction, type ExtractionOutcome } from "../extract/pipeline.js";
import { JobDeferred, PermanentJobError } from "../jobs/queue.js";
import { C, chunkedWrites, clean, nowIso, type EngineContext } from "../store/context.js";
import { openReviewTask } from "./tasks.js";

export async function trackLabels(ctx: EngineContext, trackId: string | null): Promise<string[]> {
  if (!trackId) return [];
  const snap = await ctx.db.collection(C.tracks).doc(trackId).get();
  if (!snap.exists) return [];
  const d = snap.data()!;
  return [d.code, ...Object.values((d.names ?? {}) as Record<string, string>), ...((d.aliases ?? []) as string[])].filter(Boolean);
}

async function withinBudget(ctx: EngineContext): Promise<boolean> {
  const day = nowIso(ctx).slice(0, 10);
  const snap = await ctx.db.collection(C.usage).doc(day).get();
  return (snap.data()?.extractions ?? 0) < ctx.dailyExtractionBudget;
}

async function recordUsage(ctx: EngineContext, outcome: Pick<ExtractionOutcome, "provider" | "usage">): Promise<void> {
  const day = nowIso(ctx).slice(0, 10);
  await ctx.db
    .collection(C.usage)
    .doc(day)
    .set(
      {
        extractions: FieldValue.increment(1),
        inputTokens: FieldValue.increment(outcome.usage.inputTokens),
        outputTokens: FieldValue.increment(outcome.usage.outputTokens),
        estimatedCostUsd: FieldValue.increment(outcome.usage.estimatedCostUsd),
        byProvider: { [outcome.provider]: FieldValue.increment(1) },
      },
      { merge: true },
    );
}

export async function loadRunItems(ctx: EngineContext, runId: string): Promise<ExtractedObjective[]> {
  const snap = await ctx.db.collection(C.extractionRuns).doc(runId).collection("items").orderBy("n").get();
  return snap.docs.map((d) => {
    const { n: _n, ...item } = d.data();
    return item as ExtractedObjective;
  });
}

/** Job: curriculum.extract-document. */
export async function extractDocumentJob(ctx: EngineContext, payload: { versionId: string }): Promise<{ status: string; runId: string | null; items?: number }> {
  const versionRef = ctx.db.collection(C.documentVersions).doc(payload.versionId);
  const vSnap = await versionRef.get();
  if (!vSnap.exists) throw new PermanentJobError(`Document version ${payload.versionId} not found`);
  const version = { id: vSnap.id, ...vSnap.data() } as DocumentVersion;
  if (version.extractionStatus === "succeeded") return { status: "already_extracted", runId: version.extractionRunId };
  const docSnap = await ctx.db.collection(C.documents).doc(version.documentId).get();
  const doc = docSnap.data() as CurriculumDocument;
  const cls = doc.classification;
  if (cls.unresolved.length > 0 || !cls.layoutProfile || !cls.levelId || !cls.curriculumWorkspaceId) {
    return { status: "classification_unresolved", runId: null };
  }

  const layoutKey = `${cls.layoutProfile}${cls.layoutOptions && Object.keys(cls.layoutOptions).length ? JSON.stringify(cls.layoutOptions) : ""}`;
  const cacheKey = extractionCacheKey(ctx.interpreter, version.sha256, layoutKey);
  const runId = `xr-${payload.versionId}`;
  const runRef = ctx.db.collection(C.extractionRuns).doc(runId);
  const startedAt = nowIso(ctx);

  const cached = await ctx.db.collection(C.extractionRuns).where("cacheKey", "==", cacheKey).where("status", "==", "succeeded").limit(1).get();
  let outcome: ExtractionOutcome;
  let items: ExtractedObjective[];
  let cachedFromRunId: string | null = null;
  const cachedRun = cached.docs.find((d) => d.id !== runId);
  if (cachedRun) {
    cachedFromRunId = cachedRun.id;
    items = await loadRunItems(ctx, cachedRun.id);
    const c = cachedRun.data() as ExtractionRun;
    outcome = { status: "succeeded", provider: c.provider, model: c.model, schemaVersion: c.schemaVersion, result: null, rejected: [], failure: null, stats: c.stats, usage: { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 } };
  } else {
    if (!(await withinBudget(ctx))) throw new JobDeferred(60 * 60_000, "Daily extraction budget reached");
    const bytes = await ctx.snapshots.get(version.snapshotPath);
    outcome = await runExtraction({
      bytes,
      contentType: version.contentType,
      url: doc.url,
      sha256: version.sha256,
      classification: { layoutProfile: cls.layoutProfile, language: cls.language ?? "en", layoutOptions: cls.layoutOptions ?? {} },
      expectedTrackLabels: await trackLabels(ctx, cls.trackId),
      interpreter: ctx.interpreter,
    });
    await recordUsage(ctx, outcome);
    items = outcome.result?.objectives ?? [];
  }

  const run: Omit<ExtractionRun, "id"> = {
    documentVersionId: version.id,
    documentId: version.documentId,
    sha256: version.sha256,
    provider: outcome.provider,
    model: outcome.model,
    schemaVersion: outcome.schemaVersion,
    layoutProfile: cls.layoutProfile,
    status: outcome.status,
    failure: outcome.failure,
    startedAt,
    finishedAt: nowIso(ctx),
    stats: outcome.stats,
    usage: outcome.usage,
    cacheKey,
    cachedFromRunId,
  };
  await runRef.set(clean({ ...run, documentMeta: outcome.result?.document ?? null, unresolved: outcome.result?.unresolved?.slice(0, 200) ?? [], rejected: outcome.rejected.slice(0, 100).map((r) => ({ wording: r.item.officialWording.slice(0, 500), reason: r.reason })) }));
  await chunkedWrites(
    ctx.db,
    items.map((item, n) => (b) => b.set(runRef.collection("items").doc(String(n).padStart(5, "0")), clean({ ...item, n }))),
  );

  if (outcome.status === "failed") {
    await versionRef.update({ extractionStatus: "failed", extractionRunId: runId });
    await openReviewTask(ctx, `extract--${version.id}`, {
      kind: "extraction_failed",
      priority: "high",
      title: `Extraction failed: ${doc.title}`,
      detail: `${outcome.failure?.code}: ${outcome.failure?.message}. No objectives were changed.`,
      refs: { documentId: version.documentId },
    });
    await emit(ctx, "curriculum.extraction.failed", runId, { versionId: version.id, documentId: version.documentId, runId, failure: outcome.failure });
    // Provider outages are worth retrying; deterministic failures are not.
    if (outcome.failure?.code === "PROVIDER_FAILED") throw new Error(outcome.failure.message);
    return { status: "failed", runId };
  }

  await versionRef.update({ extractionStatus: "succeeded", extractionRunId: runId });
  await emit(ctx, "curriculum.extraction.completed", runId, { versionId: version.id, documentId: version.documentId, runId, items: items.length });
  return { status: "succeeded", runId, items: items.length };
}
