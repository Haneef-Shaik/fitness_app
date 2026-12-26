import type { Operation, PerformedSet, SupersetInstance, WorkoutSession } from '@fitlog/domain';
import type { MemberData } from './types';

export interface MemberSnapshot {
  data: MemberData;
  operations: Operation[];
  drafts: Record<string, unknown>;
  ready: boolean;
  syncing: boolean;
  error: string | null;
  offline: boolean;
  /** Sync stopped on an expired or changed sign-in. Nothing was dropped; the next sign-in resumes it. */
  authPaused: boolean;
  /** When the server's copy was last loaded and durably kept (ISO time), for "Last updated" (PRD §19.3); null when unknown. */
  lastLoadedAt: string | null;
}
export interface MemberTransport {
  load(): Promise<MemberData>;
  send(operation: Operation): Promise<unknown>;
  /** Throws `AccountChangedError` unless the signed-in account is this store's owner. Other queues use it before they send; without it they never send (fail closed). */
  assertOwner?(): Promise<void>;
}
export interface StoreOptions {
  now?: () => number;
  random?: () => number;
}
export interface ReviewItem {
  id: string;
  entityId: string;
  kind: Operation['kind'];
  status: 'conflict' | 'rejected';
  error: string | null;
  createdAt: string;
}

export const UNPLANNED_REST_SECONDS = 90;
/**
 * The last-load time is kept among the drafts (beside `__profile`), so it is written in the same durable write as the data it
 * describes and every cache keeps it with no change to its rows. A cache written before it existed has no such key: unknown.
 */
export const LAST_LOADED_KEY = '__lastLoadedAt';
/**
 * The stored time is rewritten at most this often: each sync still shows its own time, but an idle 15-second sync that
 * loads nothing new changes no row in the cache. After a relaunch the time shown can be up to this much older than the
 * true last load, never newer.
 */
export const LAST_LOADED_PERSIST_MS = 60_000;
/** Draft keys the store and the session own (`__profile`, the last-load time); `saveDraft` and `mutateDraft` refuse them. */
export const isReservedDraftKey = (key: string) => key.startsWith('__');
/**
 * A stored last-load time, or null unless it is exactly the ISO form the store writes (a corrupted or impossible value
 * never shows a wrong time: '2026-02-30T…' does not survive the round trip).
 */
export function readLastLoaded(drafts: Record<string, unknown>): string | null {
  const value = drafts[LAST_LOADED_KEY];
  if (typeof value !== 'string') return null;
  const at = new Date(value);
  return !Number.isNaN(at.getTime()) && at.toISOString() === value ? value : null;
}
/** The drafts to store with a load at `loadedAt`: the stored time moves when it is missing, a minute old, or later than the load. */
export function draftsWithLoadTime(drafts: Record<string, unknown>, loadedAt: string) {
  const stored = readLastLoaded(drafts);
  const age = stored === null ? null : Date.parse(loadedAt) - Date.parse(stored);
  return age !== null && age >= 0 && age < LAST_LOADED_PERSIST_MS
    ? drafts
    : { ...drafts, [LAST_LOADED_KEY]: loadedAt };
}
export const isUnsynced = (o: Operation) => o.status !== 'synced';
export const isReview = (o: Operation) => o.status === 'conflict' || o.status === 'rejected';

/**
 * A new workout is sent only after an earlier finish or discard still on its way: the server allows one workout in progress,
 * so it would refuse the new one, and every set in it would wait for a review (PRD 7.1). A finish that waits for the member
 * holds nothing back, as it may never go.
 */
export function waitsForFinish(operations: readonly Operation[], operation: Operation): boolean {
  if (operation.kind !== 'session.create') return false;
  const inReview = new Set(operations.filter(isReview).map((o) => o.entityId));
  return operations
    .slice(0, operations.indexOf(operation))
    .some(
      (o) => o.kind === 'session.finish' && o.status === 'pending' && !inReview.has(o.entityId),
    );
}

/** A session's sync state follows its operations: a conflict is visible, pending work is pending, the rest is synced. */
export function reflectOperations(data: MemberData, operations: Operation[]): MemberData {
  const sessions = data.sessions.map((session) => {
    const mine = operations.filter((o) => o.entityId === session.id);
    if (mine.length === 0) return session;
    const syncState = mine.some(isReview)
      ? ('conflict' as const)
      : mine.some(isUnsynced)
        ? ('pending' as const)
        : ('synced' as const);
    return syncState === session.syncState ? session : { ...session, syncState };
  });
  return { ...data, sessions };
}
/** Sets that use up a plan, by exercise. A warm-up comes on top of it, so it takes no superset turn. */
export const liveSetCounts = (sets: readonly PerformedSet[]) =>
  sets.reduce(
    (counts, s) =>
      s.deletedAt || s.type === 'warmup'
        ? counts
        : counts.set(s.instanceId, (counts.get(s.instanceId) ?? 0) + 1),
    new Map<string, number>(),
  );
export function supersetInstances(
  session: WorkoutSession,
  loggedId: string,
  loggedRest: number,
): SupersetInstance[] {
  return session.instances.map((i) => ({
    id: i.id,
    supersetId: i.prescription?.supersetId ?? null,
    planned: i.prescription?.sets ?? Number.POSITIVE_INFINITY,
    restSeconds:
      i.id === loggedId ? loggedRest : (i.prescription?.restSeconds ?? UNPLANNED_REST_SECONDS),
    skipped: i.skipped,
  }));
}
