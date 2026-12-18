import type { CurriculumJob, CurriculumJobType } from "@learnapy/domain";
import { redispatch } from "../events/bus.js";
import { alignmentImpactJob, recomputeCoverageJob } from "../handlers/alignment.js";
import { applyChangeSetJob, buildChangeSetJob, promoteDueVersionsJob, rollbackChangeSet } from "../handlers/changes.js";
import { extractDocumentJob } from "../handlers/extract.js";
import { syncSourceJob } from "../handlers/sync.js";
import { C, nowIso, type EngineContext } from "../store/context.js";
import { openReviewTask } from "../handlers/tasks.js";
import { claimJob, completeJob, dueJobIds, enqueueJob, failJob } from "./queue.js";

type Handler = (ctx: EngineContext, payload: Record<string, unknown>) => Promise<unknown>;
const p = <T>(payload: Record<string, unknown>) => payload as T;

/** Job: curriculum.scheduler-tick. Enqueues due syncs (one per source per window) and version promotion. */
export async function schedulerTickJob(ctx: EngineContext): Promise<{ queued: string[] }> {
  const now = nowIso(ctx);
  const snap = await ctx.db.collection(C.sources).where("enabled", "==", true).get();
  const queued: string[] = [];
  for (const d of snap.docs) {
    const s = d.data();
    if (s.syncFrequency === "manual" || s.adapter === "manual-upload") continue;
    if (s.access?.automated !== "permitted") {
      if (s.status !== "blocked") await d.ref.update({ status: "blocked" });
      continue;
    }
    const due = s.nextScheduledSyncAt ?? s.createdAt;
    if (due > now) continue;
    const runId = `run-sched-${d.id}-${due.replace(/[^0-9]/g, "").slice(0, 12)}`;
    await enqueueJob(ctx, "curriculum.sync-source", runId, { sourceId: d.id, runId, trigger: "scheduled" });
    queued.push(runId);
  }
  await enqueueJob(ctx, "curriculum.promote-due-versions", now.slice(0, 16), {});
  return { queued };
}

export const JOB_HANDLERS: Record<CurriculumJobType, Handler> = {
  "curriculum.sync-source": (ctx, x) => syncSourceJob(ctx, p(x)),
  "curriculum.extract-document": (ctx, x) => extractDocumentJob(ctx, p(x)),
  "curriculum.build-change-set": (ctx, x) => buildChangeSetJob(ctx, p(x)),
  "curriculum.apply-change-set": (ctx, x) => applyChangeSetJob(ctx, p(x)),
  "curriculum.rollback-change-set": (ctx, x) => rollbackChangeSet(ctx, String(x["changeSetId"]), String(x["actor"]), String(x["reason"] ?? "")),
  "curriculum.promote-due-versions": (ctx) => promoteDueVersionsJob(ctx),
  "content.alignment-impact": (ctx, x) => alignmentImpactJob(ctx, p(x)),
  "curriculum.recompute-coverage": (ctx, x) => recomputeCoverageJob(ctx, p(x)),
  "curriculum.scheduler-tick": (ctx) => schedulerTickJob(ctx),
};

export type JobOutcome = "succeeded" | "failed" | "dead" | "deferred" | "not_claimed";

/** Runs one job under a lease. Safe to call from the poller, Cloud Tasks or the API concurrently. */
export async function runJob(ctx: EngineContext, jobId: string): Promise<JobOutcome> {
  const job: CurriculumJob | null = await claimJob(ctx, jobId);
  if (!job) return "not_claimed";
  const log = ctx.logger.child({ jobId, jobType: job.type, attempt: job.attempts });
  try {
    const result = await JOB_HANDLERS[job.type](ctx, job.payload);
    await completeJob(ctx, job, result);
    log.info("curriculum job succeeded");
    return "succeeded";
  } catch (err) {
    const outcome = await failJob(ctx, job, err);
    log.warn({ err, outcome }, "curriculum job failed");
    if (outcome === "dead") {
      await openReviewTask(ctx, `job--${job.id}`, {
        kind: "extraction_failed",
        priority: "high",
        title: `Background job failed permanently: ${job.type}`,
        detail: `${(err as Error).message}. Retry it from the Jobs list once the cause is fixed.`,
        refs: { documentId: null },
      });
    }
    return outcome;
  }
}

/** One poll cycle: re-dispatch stuck events, then run due jobs. Returns the number of jobs run. */
export interface PollOptions {
  /** Only run jobs of these types (job IDs are prefixed with their type). */
  types?: readonly CurriculumJobType[];
}

export async function pollOnce(ctx: EngineContext, limit = 10, opts: PollOptions = {}): Promise<number> {
  await redispatch(ctx);
  const due = await dueJobIds(ctx, opts.types ? limit * 4 : limit);
  const ids = opts.types ? due.filter((id) => opts.types!.some((t) => id.startsWith(`${t}--`))).slice(0, limit) : due;
  let ran = 0;
  for (const id of ids) if ((await runJob(ctx, id)) !== "not_claimed") ran++;
  return ran;
}

/** Runs due jobs until the queue is idle (tests, seed and CLI imports). */
export async function drainJobs(ctx: EngineContext, maxRounds = 100, opts: PollOptions = {}): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxRounds; i++) {
    const n = await pollOnce(ctx, 25, opts);
    total += n;
    if (n === 0) return total;
  }
  return total;
}

/** Re-queues a dead or failed job (admin action). */
export async function retryJob(ctx: EngineContext, jobId: string): Promise<void> {
  await ctx.db.collection(C.jobs).doc(jobId).update({ status: "queued", attempts: 0, runAfter: nowIso(ctx), leaseUntil: null, finishedAt: null });
}
