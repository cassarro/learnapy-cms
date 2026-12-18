import {
  EMPTY_SYNC_STATS,
  classificationTargetSchema,
  type CurriculumDocument,
  type CurriculumSource,
  type DocumentClassification,
  type SyncRun,
  type SyncRunStats,
} from "@learnapy/domain";
import { canonicalUrl, classifyDocument, discoverHtmlIndex, documentIdForUrl } from "../adapters/html-index.js";
import { emit } from "../events/bus.js";
import { FetchError, RateLimiter, safeFetch, type FetchPolicy } from "../fetch/safe-fetch.js";
import { enqueueJob, PermanentJobError } from "../jobs/queue.js";
import { C, clean, hashId, nowIso, type EngineContext } from "../store/context.js";
import { markDocumentUnavailable, recordDocumentVersion, type RecordOutcome } from "./documents.js";

export class SyncRefused extends Error {
  constructor(
    readonly code: "SOURCE_ACCESS_NOT_PERMITTED" | "SOURCE_PAUSED" | "SOURCE_NOT_FOUND" | "DOMAIN_NOT_ALLOWED",
    message: string,
    readonly runId: string | null = null,
  ) {
    super(message);
    this.name = "SyncRefused";
  }
}

export async function getSource(ctx: EngineContext, sourceId: string): Promise<CurriculumSource | null> {
  const snap = await ctx.db.collection(C.sources).doc(sourceId).get();
  return snap.exists ? ({ id: snap.id, ...snap.data() } as CurriculumSource) : null;
}

const FREQUENCY_MS = { daily: 86_400_000, weekly: 7 * 86_400_000, manual: 0 } as const;

export function nextScheduled(source: Pick<CurriculumSource, "syncFrequency">, from: Date): string | null {
  const ms = FREQUENCY_MS[source.syncFrequency];
  return ms ? new Date(from.getTime() + ms).toISOString() : null;
}

/** Why automated retrieval is not allowed for this source, or null when it is. */
export function accessRefusal(source: CurriculumSource): SyncRefused | null {
  if (!source.enabled) return new SyncRefused("SOURCE_PAUSED", "The source is paused");
  if (source.adapter !== "manual-upload" && source.access.automated !== "permitted") {
    return new SyncRefused(
      "SOURCE_ACCESS_NOT_PERMITTED",
      `Automated access to this source is ${source.access.automated === "unknown" ? "not yet confirmed" : "not permitted"}: ${source.access.reason || "see the source's access record"}. Upload official documents manually instead.`,
    );
  }
  return null;
}

async function createRun(ctx: EngineContext, sourceId: string, runId: string, trigger: SyncRun["trigger"], requestedBy: string, status: SyncRun["status"], errors: SyncRun["errors"] = []): Promise<void> {
  const now = nowIso(ctx);
  const run: Omit<SyncRun, "id"> = {
    sourceId,
    trigger,
    requestedBy,
    status,
    startedAt: status === "queued" ? null : now,
    finishedAt: status === "blocked" ? now : null,
    createdAt: now,
    stats: EMPTY_SYNC_STATS,
    errors,
  };
  await ctx.db.collection(C.syncRuns).doc(runId).set(clean(run));
}

/**
 * Manual "Sync now". Refusals are recorded as a `blocked` run (so history shows the
 * attempt) and thrown; no request is made to the source.
 */
export async function requestSync(ctx: EngineContext, sourceId: string, requestedBy: string, requestId: string): Promise<{ runId: string; jobId: string }> {
  const source = await getSource(ctx, sourceId);
  if (!source) throw new SyncRefused("SOURCE_NOT_FOUND", "Source not found");
  const runId = `run-${hashId(sourceId, requestId)}`;
  const refusal = accessRefusal(source);
  if (refusal) {
    await createRun(ctx, sourceId, runId, "manual", requestedBy, "blocked", [{ url: source.sourceUrl, code: refusal.code, message: refusal.message }]);
    await ctx.db.collection(C.sources).doc(sourceId).update({ lastAttemptedSyncAt: nowIso(ctx), ...(refusal.code === "SOURCE_ACCESS_NOT_PERMITTED" ? { status: "blocked" } : {}) });
    throw new SyncRefused(refusal.code, refusal.message, runId);
  }
  await createRun(ctx, sourceId, runId, "manual", requestedBy, "queued");
  const jobId = await enqueueJob(ctx, "curriculum.sync-source", runId, { sourceId, runId });
  return { runId, jobId };
}

function fetchPolicy(ctx: EngineContext, source: CurriculumSource, allowedContentTypes?: string[]): FetchPolicy {
  return {
    allowedDomains: source.allowedDomains,
    maxBytes: source.limits.maxDocumentBytes,
    timeoutMs: source.limits.requestTimeoutMs,
    allowPrivateHosts: ctx.allowPrivateHosts,
    ...(allowedContentTypes ? { allowedContentTypes } : {}),
  };
}

/** Job: curriculum.sync-source. */
export async function syncSourceJob(ctx: EngineContext, payload: { sourceId: string; runId: string; trigger?: SyncRun["trigger"] }): Promise<SyncRunStats & { status: SyncRun["status"] }> {
  const source = await getSource(ctx, payload.sourceId);
  if (!source) throw new PermanentJobError(`Source ${payload.sourceId} not found`);
  const runRef = ctx.db.collection(C.syncRuns).doc(payload.runId);
  const runSnap = await runRef.get();
  if (!runSnap.exists) await createRun(ctx, source.id, payload.runId, payload.trigger ?? "scheduled", "scheduler", "queued");
  else if (["succeeded", "partial", "failed", "blocked"].includes(runSnap.data()?.status)) return { ...(runSnap.data()?.stats as SyncRunStats), status: runSnap.data()?.status };

  const startedAt = nowIso(ctx);
  const sourceRef = ctx.db.collection(C.sources).doc(source.id);
  const refusal = accessRefusal(source);
  if (refusal) {
    await runRef.update({ status: "blocked", startedAt, finishedAt: startedAt, errors: [{ url: source.sourceUrl, code: refusal.code, message: refusal.message }] });
    await sourceRef.update({ lastAttemptedSyncAt: startedAt, nextScheduledSyncAt: nextScheduled(source, ctx.now()), ...(refusal.code === "SOURCE_ACCESS_NOT_PERMITTED" ? { status: "blocked" } : {}) });
    return { ...EMPTY_SYNC_STATS, status: "blocked" };
  }
  await runRef.update({ status: "running", startedAt });
  await emit(ctx, "curriculum.sync.started", payload.runId, { sourceId: source.id, runId: payload.runId });

  const stats: SyncRunStats = { ...EMPTY_SYNC_STATS };
  const errors: SyncRun["errors"] = [];
  const fetcher = ctx.fetchImpl ?? safeFetch;
  const limiter = new RateLimiter(source.limits.requestsPerMinute);

  if (source.adapter === "manual-upload") {
    await runRef.update({ status: "succeeded", finishedAt: nowIso(ctx), stats, errors });
    await sourceRef.update({ lastAttemptedSyncAt: startedAt, lastSuccessfulSyncAt: startedAt, nextScheduledSyncAt: null, status: "healthy", lastError: null });
    return { ...stats, status: "succeeded" };
  }

  const discovery = await discoverHtmlIndex(source.sourceUrl, source.discovery, source.allowedDomains, source.limits.maxDocumentsPerRun, async (url) => {
    await limiter.wait();
    const res = await fetcher(url, fetchPolicy(ctx, source, ["text/html", "application/xhtml"]));
    return { url: res.url, html: new TextDecoder("utf-8").decode(res.bytes ?? new Uint8Array()) };
  });
  stats.pagesFetched = discovery.pagesFetched;
  stats.documentsDiscovered = discovery.documents.length;
  errors.push(...discovery.errors);

  if (discovery.pagesFetched === 0) {
    // The index itself is unreachable: an outage, never a withdrawal.
    const finishedAt = nowIso(ctx);
    const err = discovery.errors[0] ?? { url: source.sourceUrl, code: "UNREACHABLE", message: "Index page could not be fetched" };
    await runRef.update(clean({ status: "failed", finishedAt, stats, errors }));
    await sourceRef.update({
      lastAttemptedSyncAt: startedAt,
      nextScheduledSyncAt: nextScheduled(source, ctx.now()),
      status: source.status === "healthy" ? "degraded" : "failing",
      lastError: { code: err.code, message: err.message, at: finishedAt },
    });
    await emit(ctx, "curriculum.sync.failed", payload.runId, { sourceId: source.id, runId: payload.runId, error: err });
    return { ...stats, status: "failed" };
  }

  for (const d of discovery.documents) {
    const classification = classifyDocument(source.discovery.classificationRules, d);
    const documentId = documentIdForUrl(d.url);
    const existingSnap = await ctx.db.collection(C.documents).doc(documentId).get();
    const existing = existingSnap.exists ? (existingSnap.data() as CurriculumDocument) : null;
    if (!existing) await emit(ctx, "curriculum.source.discovered", `${source.id}--${documentId}`, { sourceId: source.id, documentId, url: d.url });
    try {
      await limiter.wait();
      const res = await fetcher(d.url, fetchPolicy(ctx, source), existing?.latestVersionId ? existing.httpCache : {});
      if (res.status === 304 || !res.bytes) {
        stats.documentsUnchanged++;
        await ctx.db.collection(C.documents).doc(documentId).update({ lastCheckedAt: nowIso(ctx), lastSeenAt: nowIso(ctx), status: "active", consecutiveFailures: 0, classification });
        continue;
      }
      const out: RecordOutcome = await recordDocumentVersion(ctx, {
        sourceId: source.id,
        url: d.url,
        title: d.title,
        discoveredFrom: d.discoveredFrom,
        classification,
        bytes: res.bytes,
        contentType: res.contentType,
        via: "fetch",
        uploadedBy: null,
        http: { status: res.status, etag: res.etag, lastModified: res.lastModified },
      });
      if (out.outcome === "unchanged" || out.outcome === "duplicate") stats.documentsUnchanged++;
      else if (out.outcome === "new") {
        stats.documentsNew++;
        stats.extractionsQueued++;
      } else if (out.outcome === "changed") {
        stats.documentsChanged++;
        stats.extractionsQueued++;
      }
      else stats.documentsFailed++;
      if (out.outcome === "unresolved") errors.push({ url: d.url, code: "CLASSIFICATION_UNRESOLVED", message: "No classification rule matched; review task created" });
      if (out.outcome === "unsupported") errors.push({ url: d.url, code: "UNSUPPORTED_FORMAT", message: "Format is not supported for extraction" });
    } catch (err) {
      const fe = err instanceof FetchError ? err : null;
      const code = fe?.code ?? "FETCH_FAILED";
      errors.push({ url: d.url, code, message: (err as Error).message });
      if (fe && ["HTTP_ERROR", "TIMEOUT", "NETWORK"].includes(fe.code)) {
        stats.documentsUnavailable++;
        await markDocumentUnavailable(ctx, { sourceId: source.id, url: d.url, title: d.title, discoveredFrom: d.discoveredFrom, classification, error: `${code}: ${fe.message}` });
      } else {
        stats.documentsFailed++;
      }
    }
  }

  const finishedAt = nowIso(ctx);
  const problems = stats.documentsFailed + stats.documentsUnavailable + discovery.errors.length;
  const status: SyncRun["status"] = problems > 0 ? "partial" : "succeeded";
  await runRef.update(clean({ status, finishedAt, stats, errors: errors.slice(0, 200) }));
  await sourceRef.update(
    clean({
      lastAttemptedSyncAt: startedAt,
      lastSuccessfulSyncAt: startedAt,
      nextScheduledSyncAt: nextScheduled(source, ctx.now()),
      status: problems > 0 ? "degraded" : "healthy",
      lastError: problems > 0 ? { code: errors[0]?.code ?? "PARTIAL", message: `${problems} document(s) could not be processed`, at: finishedAt } : null,
    }),
  );
  await emit(ctx, "curriculum.sync.completed", payload.runId, { sourceId: source.id, runId: payload.runId, status, stats });
  return { ...stats, status };
}

export interface UploadInput {
  sourceId: string;
  url: string;
  title: string;
  bytes: Uint8Array;
  contentType: string;
  classification: unknown;
  uploadedBy: string;
  requestId: string;
}

/**
 * Manual upload of an official document. The declared URL must belong to the
 * source's allowed domains so provenance always points at the official publisher.
 */
export async function ingestUpload(ctx: EngineContext, input: UploadInput): Promise<{ runId: string } & RecordOutcome> {
  const source = await getSource(ctx, input.sourceId);
  if (!source) throw new SyncRefused("SOURCE_NOT_FOUND", "Source not found");
  const url = canonicalUrl(input.url);
  if (!source.allowedDomains.includes(new URL(url).hostname)) {
    throw new SyncRefused("DOMAIN_NOT_ALLOWED", `The official URL must be on one of: ${source.allowedDomains.join(", ")}`);
  }
  const target = classificationTargetSchema.parse(input.classification);
  const classification: DocumentClassification = { ...target, confidence: 1, unresolved: [] };
  const runId = `run-${hashId(input.sourceId, "upload", input.requestId)}`;
  await createRun(ctx, source.id, runId, "upload", input.uploadedBy, "running");
  const out = await recordDocumentVersion(ctx, {
    sourceId: source.id,
    url,
    title: input.title,
    discoveredFrom: null,
    classification,
    bytes: input.bytes,
    contentType: input.contentType,
    via: "upload",
    uploadedBy: input.uploadedBy,
    http: { status: null, etag: null, lastModified: null },
  });
  const stats: SyncRunStats = {
    ...EMPTY_SYNC_STATS,
    documentsDiscovered: 1,
    documentsNew: out.outcome === "new" ? 1 : 0,
    documentsChanged: out.outcome === "changed" ? 1 : 0,
    documentsUnchanged: out.outcome === "unchanged" || out.outcome === "duplicate" ? 1 : 0,
    documentsFailed: out.outcome === "unsupported" ? 1 : 0,
    extractionsQueued: out.outcome === "new" || out.outcome === "changed" ? 1 : 0,
  };
  const errors =
    out.outcome === "duplicate"
      ? [{ url, code: "DUPLICATE_DOCUMENT", message: `Identical to document ${out.duplicateOfDocumentId}; not imported again` }]
      : out.outcome === "unsupported"
        ? [{ url, code: "UNSUPPORTED_FORMAT", message: "Only PDF, HTML and plain text can be extracted" }]
        : [];
  await ctx.db.collection(C.syncRuns).doc(runId).update(clean({ status: out.outcome === "unsupported" ? "failed" : "succeeded", finishedAt: nowIso(ctx), stats, errors }));
  await emit(ctx, "curriculum.sync.completed", runId, { sourceId: source.id, runId, status: "succeeded", stats });
  return { runId, ...out };
}
