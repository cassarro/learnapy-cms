import type { ReviewTask } from "@learnapy/domain";
import { C, clean, nowIso, type EngineContext } from "../store/context.js";

export type NewReviewTask = Pick<ReviewTask, "kind" | "priority" | "title" | "detail"> & {
  refs?: Partial<ReviewTask["refs"]>;
  organisationId?: string | null;
  workspaceId?: string | null;
};

/** Creates a review task once per deterministic ID; an open task is left untouched. */
export async function openReviewTask(ctx: EngineContext, id: string, task: NewReviewTask): Promise<boolean> {
  const doc: Omit<ReviewTask, "id"> = {
    kind: task.kind,
    status: "open",
    priority: task.priority,
    title: task.title.slice(0, 300),
    detail: task.detail.slice(0, 4000),
    refs: { changeSetId: null, documentId: null, objectiveId: null, packageId: null, ...task.refs },
    organisationId: task.organisationId ?? null,
    workspaceId: task.workspaceId ?? null,
    createdAt: nowIso(ctx),
    resolvedAt: null,
    resolvedBy: null,
  };
  try {
    await ctx.db.collection(C.reviewTasks).doc(id).create(clean(doc));
    return true;
  } catch (err) {
    if ((err as { code?: number }).code !== 6) throw err;
    return false;
  }
}

export async function resolveReviewTask(ctx: EngineContext, id: string, by: string, status: "resolved" | "dismissed" = "resolved"): Promise<void> {
  const ref = ctx.db.collection(C.reviewTasks).doc(id);
  const snap = await ref.get();
  if (snap.exists && snap.data()?.status === "open") await ref.update({ status, resolvedAt: nowIso(ctx), resolvedBy: by });
}
