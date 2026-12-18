import { createHash } from "node:crypto";
import { z } from "zod";
import type { TaskEnvelope } from "@learnapy/content-contracts";
import { enqueueJob, pollOnce, runJob, type EngineContext } from "@learnapy/curriculum-engine";
import { AppError, parseInput, type Logger } from "@learnapy/server-core";
import type { TaskHandler } from "./app.js";

export const RUN_JOB_TASK = "curriculum.run-job";

/**
 * Envelope for dispatching one curriculum job through Cloud Tasks. Job IDs contain dots,
 * which task IDs may not, so the task ID is a hash of the job ID (stable, so Cloud Tasks
 * de-duplicates repeated dispatches of the same job).
 */
export function runJobEnvelope(jobId: string, requestedBy = "curriculum-dispatcher"): TaskEnvelope {
  const taskId = `cj-${createHash("sha256").update(jobId).digest("hex").slice(0, 40)}`;
  return { taskId, taskType: RUN_JOB_TASK, workspaceId: null, requestedBy, attempt: 1, payload: { jobId } };
}

/** Cloud Tasks entry point: `{ taskType: "curriculum.run-job", payload: { jobId } }`. */
export function curriculumTaskHandler(ctx: EngineContext): TaskHandler {
  return async (task, log) => {
    const { jobId } = parseInput(z.object({ jobId: z.string().min(3).max(300) }).strict(), task.payload, "body");
    const outcome = await runJob(ctx, jobId);
    log.info({ jobId, outcome }, "curriculum job processed");
    // A failed attempt is recorded on the job (with backoff); signal Cloud Tasks to retry.
    if (outcome === "failed") throw new AppError("INTERNAL", `Job ${jobId} failed; it will be retried`);
  };
}

export interface LoopOptions {
  pollIntervalMs: number;
  schedulerIntervalSeconds: number;
  logger: Logger;
}

/** Local/single-instance loops. Each tick is idempotent (keyed jobs and leases), so overlapping instances are safe. */
export function startCurriculumLoops(ctx: EngineContext, opts: LoopOptions): () => void {
  const timers: NodeJS.Timeout[] = [];
  let polling = false;
  if (opts.pollIntervalMs > 0) {
    timers.push(
      setInterval(() => {
        if (polling) return;
        polling = true;
        pollOnce(ctx, 10)
          .then((n) => n > 0 && opts.logger.debug({ ran: n }, "curriculum jobs ran"))
          .catch((err: unknown) => opts.logger.error({ err }, "curriculum poll failed"))
          .finally(() => (polling = false));
      }, opts.pollIntervalMs),
    );
  }
  if (opts.schedulerIntervalSeconds > 0) {
    const tick = () =>
      enqueueJob(ctx, "curriculum.scheduler-tick", new Date().toISOString().slice(0, 16), {}).catch((err: unknown) => opts.logger.error({ err }, "scheduler tick failed"));
    void tick();
    timers.push(setInterval(tick, opts.schedulerIntervalSeconds * 1000));
  }
  return () => timers.forEach(clearInterval);
}
