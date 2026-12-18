import type { CurriculumDocument, DocumentClassification, DocumentFormat, DocumentVersion } from "@learnapy/domain";
import { canonicalUrl, documentIdForUrl } from "../adapters/html-index.js";
import { emit } from "../events/bus.js";
import { detectFormat } from "../extract/text.js";
import { C, clean, nowIso, sha256Hex, type EngineContext } from "../store/context.js";
import { openReviewTask } from "./tasks.js";

export interface IncomingDocument {
  sourceId: string;
  url: string;
  title: string;
  discoveredFrom: string | null;
  classification: DocumentClassification;
  bytes: Uint8Array;
  contentType: string;
  via: "fetch" | "upload";
  uploadedBy: string | null;
  http: DocumentVersion["http"];
}

export interface RecordOutcome {
  documentId: string;
  versionId: string;
  outcome: "new" | "changed" | "unchanged" | "duplicate" | "unsupported" | "unresolved";
  duplicateOfDocumentId: string | null;
}

export const versionIdFor = (documentId: string, sha256: string) => `${documentId}--${sha256.slice(0, 16)}`;

const EXTRACTABLE: DocumentFormat[] = ["pdf", "html", "text"];

/**
 * Records one retrieval of an official document: hash, immutable snapshot, version,
 * duplicate detection and the discovery/update event that triggers extraction.
 * Same bytes as before → unchanged, and nothing downstream runs.
 */
export async function recordDocumentVersion(ctx: EngineContext, input: IncomingDocument): Promise<RecordOutcome> {
  const url = canonicalUrl(input.url);
  const documentId = documentIdForUrl(url);
  const sha256 = sha256Hex(input.bytes);
  const versionId = versionIdFor(documentId, sha256);
  const now = nowIso(ctx);
  const docRef = ctx.db.collection(C.documents).doc(documentId);
  const versionRef = ctx.db.collection(C.documentVersions).doc(versionId);
  const format = detectFormat(input.contentType, url, input.bytes);

  const [docSnap, versionSnap, sameBytes] = await Promise.all([
    docRef.get(),
    versionRef.get(),
    ctx.db.collection(C.documentVersions).where("sha256", "==", sha256).limit(5).get(),
  ]);
  const existing = docSnap.exists ? (docSnap.data() as CurriculumDocument) : null;
  const duplicateOf = sameBytes.docs.map((d) => d.data() as DocumentVersion).find((v) => v.documentId !== documentId)?.documentId ?? null;

  const docFields: Partial<CurriculumDocument> = {
    sourceId: input.sourceId,
    url,
    title: input.title.slice(0, 300),
    discoveredFrom: input.discoveredFrom,
    format,
    classification: input.classification,
    status: EXTRACTABLE.includes(format) ? "active" : "unsupported",
    httpCache: { etag: input.http.etag, lastModified: input.http.lastModified },
    lastSeenAt: now,
    lastCheckedAt: now,
    consecutiveFailures: 0,
    duplicateOfDocumentId: duplicateOf,
  };

  if (versionSnap.exists) {
    await docRef.set(clean(docFields), { merge: true });
    return { documentId, versionId, outcome: "unchanged", duplicateOfDocumentId: duplicateOf };
  }

  const snapshotPath = await ctx.snapshots.put(sha256, input.bytes, input.contentType);
  const unresolved = input.classification.unresolved.length > 0;
  const outcome: RecordOutcome["outcome"] = !EXTRACTABLE.includes(format)
    ? "unsupported"
    : duplicateOf
      ? "duplicate"
      : unresolved
        ? "unresolved"
        : existing
          ? "changed"
          : "new";
  const version: Omit<DocumentVersion, "id"> = {
    documentId,
    sourceId: input.sourceId,
    sha256,
    sizeBytes: input.bytes.byteLength,
    contentType: input.contentType,
    retrievedAt: now,
    retrievedVia: input.via,
    uploadedBy: input.uploadedBy,
    snapshotPath,
    http: input.http,
    extractionStatus: outcome === "unsupported" ? "unsupported" : outcome === "duplicate" ? "skipped_duplicate" : "pending",
    extractionRunId: null,
  };
  await ctx.db.runTransaction(async (tx) => {
    tx.set(versionRef, clean(version));
    tx.set(docRef, clean({ ...docFields, latestVersionId: versionId, ...(existing ? {} : { firstSeenAt: now }) }), { merge: true });
  });

  if (outcome === "unresolved") {
    await openReviewTask(ctx, `classify--${documentId}`, {
      kind: "classification_unresolved",
      priority: "normal",
      title: `Classify document: ${input.title}`,
      detail: `No classification rule matched ${url}. Unresolved: ${input.classification.unresolved.join(", ")}. Nothing was imported.`,
      refs: { documentId },
    });
  }
  if (outcome === "unsupported") {
    await openReviewTask(ctx, `unsupported--${versionId}`, {
      kind: "extraction_failed",
      priority: "low",
      title: `Unsupported format: ${input.title}`,
      detail: `${url} is ${format} (${input.contentType}); only PDF, HTML and plain text are extracted.`,
      refs: { documentId },
    });
  }
  await emit(ctx, existing ? "curriculum.document.updated" : "curriculum.document.discovered", versionId, {
    documentId,
    versionId,
    sourceId: input.sourceId,
    url,
    sha256,
    duplicateOfDocumentId: duplicateOf,
    extract: outcome === "new" || outcome === "changed",
  });
  return { documentId, versionId, outcome, duplicateOfDocumentId: duplicateOf };
}

/** Marks a document unavailable after a failed check. Objectives are never touched by an outage. */
export async function markDocumentUnavailable(ctx: EngineContext, input: { sourceId: string; url: string; title: string; discoveredFrom: string | null; classification: DocumentClassification; error: string }): Promise<string> {
  const url = canonicalUrl(input.url);
  const documentId = documentIdForUrl(url);
  const ref = ctx.db.collection(C.documents).doc(documentId);
  const now = nowIso(ctx);
  await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      tx.update(ref, { status: "unavailable", lastCheckedAt: now, consecutiveFailures: (snap.data()?.consecutiveFailures ?? 0) + 1, lastError: input.error });
    } else {
      tx.set(
        ref,
        clean({
          sourceId: input.sourceId,
          url,
          title: input.title,
          discoveredFrom: input.discoveredFrom,
          format: "other",
          classification: input.classification,
          status: "unavailable",
          httpCache: { etag: null, lastModified: null },
          latestVersionId: null,
          firstSeenAt: now,
          lastSeenAt: null,
          lastCheckedAt: now,
          consecutiveFailures: 1,
          duplicateOfDocumentId: null,
          lastError: input.error,
        }),
      );
    }
  });
  return documentId;
}
