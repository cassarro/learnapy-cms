import {
  EXTRACTION_SCHEMA_VERSION,
  extractionResultSchema,
  type ClassificationTarget,
  type ExtractedObjective,
  type ExtractionResult,
} from "@learnapy/domain";
import { normalizeWording } from "../text/normalize.js";
import { groundObjectives, MAX_UNGROUNDED_RATIO } from "./grounding.js";
import type { InterpretOutput, StructuredInterpreter } from "./interpreter.js";
import { detectFormat, extractPages, ExtractionError } from "./text.js";

export type ExtractionFailureCode = ExtractionError["code"] | "CLASSIFICATION_CONFLICT";

export interface ExtractionInput {
  bytes: Uint8Array;
  contentType: string;
  url: string;
  sha256: string;
  classification: Pick<ClassificationTarget, "layoutProfile" | "language" | "layoutOptions">;
  /** Labels the document may use for its declared track (code and localised names). Empty when no track. */
  expectedTrackLabels: string[];
  interpreter: StructuredInterpreter;
}

export interface ExtractionOutcome {
  status: "succeeded" | "failed";
  provider: string;
  model: string;
  schemaVersion: string;
  result: ExtractionResult | null;
  rejected: { item: ExtractedObjective; reason: string }[];
  failure: { code: ExtractionFailureCode; message: string } | null;
  stats: { pages: number; items: number; unresolved: number; rejectedUngrounded: number };
  usage: InterpretOutput["usage"];
}

export function extractionCacheKey(interpreter: Pick<StructuredInterpreter, "provider" | "model">, sha256: string, layoutKey: string): string {
  return `${interpreter.provider}:${interpreter.model}:${EXTRACTION_SCHEMA_VERSION}:${layoutKey}:${sha256}`;
}

const label = (s: string) => normalizeWording(s).replace(/\s+/g, " ");

/**
 * Compares the track a document prints on its cover with the track it was classified
 * under. A mismatch means a wrong link or upload, so nothing is imported (spec §15).
 */
export function classificationConflict(documentTrack: string | null, expectedTrackLabels: string[]): string | null {
  if (!documentTrack) return null;
  const printed = label(documentTrack);
  if (expectedTrackLabels.length === 0) return `Document states track "${documentTrack}" but was classified without a track`;
  const ok = expectedTrackLabels.some((l) => {
    const e = label(l);
    return e === printed || printed.endsWith(` ${e}`) || e.endsWith(` ${printed}`);
  });
  return ok ? null : `Document states track "${documentTrack}" but was classified as ${expectedTrackLabels[0]}`;
}

/**
 * Text extraction → interpretation → schema validation → grounding → consistency.
 * Pure: no Firestore or network. The caller persists the outcome.
 */
export async function runExtraction(input: ExtractionInput): Promise<ExtractionOutcome> {
  const base = { provider: input.interpreter.provider, model: input.interpreter.model, schemaVersion: EXTRACTION_SCHEMA_VERSION };
  let usage: InterpretOutput["usage"] = { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
  let pageCount = 0;
  const fail = (code: ExtractionFailureCode, message: string, rejected: ExtractionOutcome["rejected"] = []): ExtractionOutcome => ({
    ...base,
    status: "failed",
    result: null,
    rejected,
    failure: { code, message },
    stats: { pages: pageCount, items: 0, unresolved: 0, rejectedUngrounded: rejected.length },
    usage,
  });

  try {
    const format = detectFormat(input.contentType, input.url, input.bytes);
    const pages = await extractPages(format, input.bytes);
    pageCount = pages.length;
    // Anything the provider throws is a provider failure (retryable), never a document defect.
    const out = await input.interpreter.interpret({ pages, sha256: input.sha256, classification: input.classification }).catch((err: unknown) => {
      throw err instanceof ExtractionError ? err : new ExtractionError("PROVIDER_FAILED", err instanceof Error ? err.message : String(err));
    });
    usage = out.usage;
    const parsed = extractionResultSchema.safeParse(out.result);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail("SCHEMA_INVALID", `Provider output does not match ${EXTRACTION_SCHEMA_VERSION}: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`.trim());
    }
    const result = parsed.data;
    const { grounded, rejected } = groundObjectives(result.objectives, pages);
    if (result.objectives.length === 0) return fail("NO_OBJECTIVES", "No learning outcomes were recognised in the document");
    if (rejected.length / result.objectives.length > MAX_UNGROUNDED_RATIO) {
      return fail("UNGROUNDED_OUTPUT", `${rejected.length} of ${result.objectives.length} extracted outcomes do not occur in the source text`, rejected);
    }
    const conflict = classificationConflict(result.document.trackName, input.expectedTrackLabels);
    if (conflict) return fail("CLASSIFICATION_CONFLICT", conflict);
    return {
      ...base,
      status: "succeeded",
      result: { ...result, objectives: grounded },
      rejected,
      failure: null,
      stats: { pages: pages.length, items: grounded.length, unresolved: result.unresolved.length, rejectedUngrounded: rejected.length },
      usage,
    };
  } catch (err) {
    if (err instanceof ExtractionError) return fail(err.code, err.message);
    return fail("CORRUPT_DOCUMENT", err instanceof Error ? err.message : String(err));
  }
}
