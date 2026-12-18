import { z } from "zod";
import { baseEnvShape, refineBaseEnv } from "@learnapy/server-core";

const bool = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");

export const workerEnvSchema = z
  .object({
    ...baseEnvShape,
    FIREBASE_STORAGE_BUCKET: z.string().min(3).optional(),
    /** 0 disables the in-process poller (production uses Cloud Tasks → POST /tasks/curriculum.run-job). */
    CURRICULUM_JOB_POLL_INTERVAL_MS: z.coerce.number().int().min(0).default(0),
    /** 0 disables the in-process scheduler (production uses Cloud Scheduler). */
    SCHEDULER_INTERVAL_SECONDS: z.coerce.number().int().min(0).default(0),
    /** Only the deterministic local interpreter is wired; a hosted LLM provider is an open decision (docs/CURRICULUM-ENGINE.md §14). */
    CURRICULUM_AI_PROVIDER: z.enum(["layout-rules"]).default("layout-rules"),
    CURRICULUM_DAILY_EXTRACTION_BUDGET: z.coerce.number().int().min(0).default(200),
    CURRICULUM_FETCH_ALLOW_PRIVATE_HOSTS: bool,
  })
  .superRefine((env, ctx) => {
    refineBaseEnv(env, ctx);
    if (env.CURRICULUM_FETCH_ALLOW_PRIVATE_HOSTS && env.APP_ENV !== "local" && env.APP_ENV !== "test") {
      ctx.addIssue({ code: "custom", path: ["CURRICULUM_FETCH_ALLOW_PRIVATE_HOSTS"], message: "Private-host fetching is only allowed in local/test" });
    }
  });

export type WorkerConfig = z.infer<typeof workerEnvSchema>;
