import type { CurriculumEventType } from "@learnapy/domain";
import { C, clean, hashId, nowIso, type EngineContext } from "../store/context.js";

export interface CurriculumEvent {
  id: string;
  type: CurriculumEventType;
  key: string;
  occurredAt: string;
  payload: Record<string, unknown>;
  dispatched: boolean;
}

export type EventSubscriber = (ctx: EngineContext, event: CurriculumEvent) => Promise<void>;

/**
 * Durable outbox. The event ID is derived from (type, key), so re-emitting after a
 * retry is a no-op. Subscribers must be idempotent (they enqueue keyed jobs).
 */
export async function emitEvent(
  ctx: EngineContext,
  subscribers: ReadonlyMap<CurriculumEventType, EventSubscriber[]>,
  type: CurriculumEventType,
  key: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const id = hashId(type, key);
  const ref = ctx.db.collection(C.events).doc(id);
  const event: CurriculumEvent = { id, type, key, occurredAt: nowIso(ctx), payload: clean(payload), dispatched: false };
  try {
    await ref.create(event);
  } catch (err) {
    if ((err as { code?: number }).code !== 6) throw err;
    const existing = await ref.get();
    if (existing.data()?.dispatched) return;
  }
  await dispatchEvent(ctx, subscribers, event);
}

export async function dispatchEvent(ctx: EngineContext, subscribers: ReadonlyMap<CurriculumEventType, EventSubscriber[]>, event: CurriculumEvent): Promise<void> {
  for (const sub of subscribers.get(event.type) ?? []) await sub(ctx, event);
  await ctx.db.collection(C.events).doc(event.id).update({ dispatched: true, dispatchedAt: nowIso(ctx) });
}

/** Re-dispatches events whose subscribers did not finish (crash between write and dispatch). */
export async function dispatchPendingEvents(ctx: EngineContext, subscribers: ReadonlyMap<CurriculumEventType, EventSubscriber[]>, olderThanMs = 30_000): Promise<number> {
  const cutoff = new Date(ctx.now().getTime() - olderThanMs).toISOString();
  const snap = await ctx.db.collection(C.events).where("dispatched", "==", false).where("occurredAt", "<=", cutoff).limit(50).get();
  for (const d of snap.docs) await dispatchEvent(ctx, subscribers, d.data() as CurriculumEvent);
  return snap.size;
}
