import { z } from "zod";
import {
  curriculumSourceSchema,
  curriculumWorkspaceSchema,
  frameworkSchema,
  jurisdictionSchema,
  levelSchema,
  stageSchema,
  subjectSchema,
  trackSchema,
} from "@learnapy/domain";
import { C, clean, nowIso, type EngineContext } from "../store/context.js";

const RUNTIME_FIELDS = ["lastSuccessfulSyncAt", "lastAttemptedSyncAt", "nextScheduledSyncAt", "status", "lastError", "createdAt", "updatedAt"] as const;

export const registryFileSchema = z.object({
  taxonomy: z.object({
    jurisdictions: z.array(jurisdictionSchema),
    frameworks: z.array(frameworkSchema),
    subjects: z.array(subjectSchema),
    stages: z.array(stageSchema),
    levels: z.array(levelSchema),
    tracks: z.array(trackSchema.extend({ aliases: z.array(z.string()).optional() })),
    curriculumWorkspaces: z.array(curriculumWorkspaceSchema),
  }),
  sources: z.array(curriculumSourceSchema.omit(Object.fromEntries(RUNTIME_FIELDS.map((k) => [k, true])) as Record<(typeof RUNTIME_FIELDS)[number], true>)),
});
export type RegistryFile = z.infer<typeof registryFileSchema>;

/**
 * Upserts taxonomy and source configuration from a registry file. Runtime state
 * (health, schedule, last error) is preserved so re-loading never resets monitoring.
 */
export async function loadRegistry(ctx: EngineContext, raw: unknown): Promise<{ sources: string[] }> {
  const reg = registryFileSchema.parse(raw);
  const batch = ctx.db.batch();
  const put = (col: string, items: { id: string }[]) => {
    for (const { id, ...rest } of items) batch.set(ctx.db.collection(col).doc(id), clean(rest));
  };
  put(C.jurisdictions, reg.taxonomy.jurisdictions);
  put(C.frameworks, reg.taxonomy.frameworks);
  put(C.subjects, reg.taxonomy.subjects);
  put(C.stages, reg.taxonomy.stages);
  put(C.levels, reg.taxonomy.levels);
  put(C.tracks, reg.taxonomy.tracks);
  put(C.curriculumWorkspaces, reg.taxonomy.curriculumWorkspaces);
  await batch.commit();

  const now = nowIso(ctx);
  for (const { id, ...source } of reg.sources) {
    const ref = ctx.db.collection(C.sources).doc(id);
    const snap = await ref.get();
    const runtime = snap.exists
      ? {}
      : {
          lastSuccessfulSyncAt: null,
          lastAttemptedSyncAt: null,
          nextScheduledSyncAt: source.syncFrequency === "manual" ? null : now,
          status: source.access.automated === "permitted" || source.adapter === "manual-upload" ? "healthy" : "blocked",
          lastError: null,
          createdAt: now,
        };
    await ref.set(clean({ ...source, ...runtime, updatedAt: now }), { merge: true });
  }
  return { sources: reg.sources.map((s) => s.id) };
}
