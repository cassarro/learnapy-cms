import type { CurriculumEventType } from "@learnapy/domain";
import { enqueueJob } from "../jobs/queue.js";
import type { EngineContext } from "../store/context.js";
import { dispatchPendingEvents, emitEvent, type EventSubscriber } from "./outbox.js";

/** Event → follow-up job wiring. Every subscriber only enqueues keyed (idempotent) jobs. */
export const SUBSCRIBERS: ReadonlyMap<CurriculumEventType, EventSubscriber[]> = new Map<CurriculumEventType, EventSubscriber[]>([
  [
    "curriculum.document.discovered",
    [
      async (ctx, e) => {
        if (e.payload["extract"] === true) await enqueueJob(ctx, "curriculum.extract-document", String(e.payload["versionId"]), { versionId: e.payload["versionId"] });
      },
    ],
  ],
  [
    "curriculum.document.updated",
    [
      async (ctx, e) => {
        if (e.payload["extract"] === true) await enqueueJob(ctx, "curriculum.extract-document", String(e.payload["versionId"]), { versionId: e.payload["versionId"] });
      },
    ],
  ],
  [
    "curriculum.extraction.completed",
    [async (ctx, e) => void (await enqueueJob(ctx, "curriculum.build-change-set", String(e.payload["versionId"]), { versionId: e.payload["versionId"] }))],
  ],
  [
    "curriculum.objective.revision_approved",
    [
      async (ctx, e) =>
        void (await enqueueJob(ctx, "content.alignment-impact", `${String(e.payload["changeSetId"])}--${String(e.payload["mode"] ?? "apply")}`, {
          changeSetId: e.payload["changeSetId"],
          mode: e.payload["mode"] ?? "apply",
        })),
    ],
  ],
]);

export const emit = (ctx: EngineContext, type: CurriculumEventType, key: string, payload: Record<string, unknown>) => emitEvent(ctx, SUBSCRIBERS, type, key, payload);
export const redispatch = (ctx: EngineContext) => dispatchPendingEvents(ctx, SUBSCRIBERS);
