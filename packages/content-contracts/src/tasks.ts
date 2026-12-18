import { z } from "zod";
import { idSchema } from "@learnapy/domain";

/** Envelope for Cloud Tasks → content-worker requests. Handlers arrive in later phases. */
export const taskEnvelopeSchema = z
  .object({
    taskId: idSchema,
    taskType: z.string().regex(/^[a-z]+(?:\.[a-z-]+)+$/, "e.g. ai.generate-draft"),
    workspaceId: idSchema,
    requestedBy: z.string().min(1),
    attempt: z.number().int().min(1).default(1),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();
export type TaskEnvelope = z.infer<typeof taskEnvelopeSchema>;
