import { z } from "zod";
import { idSchema } from "@learnapy/domain";

/** Envelope for Cloud Tasks → content-worker requests. */
export const taskEnvelopeSchema = z
  .object({
    taskId: idSchema,
    taskType: z.string().regex(/^[a-z]+(?:\.[a-z-]+)+$/, "e.g. ai.generate-draft"),
    /** Null for platform-level tasks such as canonical curriculum jobs. */
    workspaceId: idSchema.nullable(),
    requestedBy: z.string().min(1),
    attempt: z.number().int().min(1).default(1),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();
export type TaskEnvelope = z.infer<typeof taskEnvelopeSchema>;
