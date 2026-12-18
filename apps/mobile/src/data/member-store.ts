import {
  adjustRest,
  canLinkOccurrence,
  classifyOperationFailure,
  isDoubleTap,
  isArchivedDay,
  localDateAt,
  nextInstanceAfterSet,
  operationSchema,
  performedSetSchema,
  programmeSchema,
  rebaseReviewedOperation,
  restAfterCommit,
  restSecondsForCommit,
  retryDelaySeconds,
  timeCorrectionProblem,
  validateSetForExercise,
  type Occurrence,
  type Operation,
  type PerformedSet,
  type PlanDay,
  type Programme,
  type SetInput,
  type SupersetInstance,
  type TimeCorrection,
  type WorkoutSession,
} from '@fitlog/domain';
import { CorrectionRefusedError, refusedForStaleBase, shiftLocalWorkout } from './correction';
import { AccountChangedError } from './owner-guard';
import { parseSession } from './session-parse';
import type { LocalCache, MemberData, Profile } from './types';
import { emptyMemberData } from './types';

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

const UNPLANNED_REST_SECONDS = 90;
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
const isReservedDraftKey = (key: string) => key.startsWith('__');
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
function draftsWithLoadTime(drafts: Record<string, unknown>, loadedAt: string) {
  const stored = readLastLoaded(drafts);
  const age = stored === null ? null : Date.parse(loadedAt) - Date.parse(stored);
  return age !== null && age >= 0 && age < LAST_LOADED_PERSIST_MS
    ? drafts
    : { ...drafts, [LAST_LOADED_KEY]: loadedAt };
}
const isUnsynced = (o: Operation) => o.status !== 'synced';
const isReview = (o: Operation) => o.status === 'conflict' || o.status === 'rejected';

/** A session's sync state follows its operations: a conflict is visible, pending work is pending, the rest is synced. */
function reflectOperations(data: MemberData, operations: Operation[]): MemberData {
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
const liveSetCounts = (sets: readonly PerformedSet[]) =>
  sets.reduce(
    (counts, s) =>
      s.deletedAt ? counts : counts.set(s.instanceId, (counts.get(s.instanceId) ?? 0) + 1),
    new Map<string, number>(),
  );
function supersetInstances(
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

export function createMemberStore(
  profile: Profile,
  cache: LocalCache,
  transport: MemberTransport,
  uuid: () => string,
  options: StoreOptions = {},
) {
  const clock = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const stamp = () => new Date(clock()).toISOString();
  let snapshot: MemberSnapshot = {
    data: emptyMemberData(),
    operations: [],
    drafts: {},
    ready: false,
    syncing: false,
    error: null,
    offline: false,
    authPaused: false,
    lastLoadedAt: null,
  };
  const listeners = new Set<() => void>();
  let serial: Promise<unknown> = Promise.resolve();
  let syncing: Promise<void> | undefined;
  let closed = false;
  let closing: Promise<void> | undefined;
  /** When a failed operation may be sent again. Memory only: a relaunch tries everything pending once. */
  /** Operations the server accepted whose "synced" record could not be written yet. */
  const accepted = new Set<string>();
  const retryAt = new Map<string, number>();
  let lastCommit: { sessionId: string; input: SetInput; committedAtMs: number } | null = null;

  const notify = (patch: Partial<MemberSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((l) => l());
  };
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const task = serial.then(work);
    serial = task.catch(() => {});
    return task;
  };
  /** Resolves only after the cache acknowledged the write, so callers can treat it as durable. */
  async function persist(
    data: MemberData,
    operations = snapshot.operations,
    drafts = snapshot.drafts,
  ) {
    await cache.write(data, operations, drafts);
    notify({ data, operations, drafts, error: null });
  }
  const persistOperations = (operations: Operation[]) =>
    persist(reflectOperations(snapshot.data, operations), operations);
  function op(
    kind: Operation['kind'],
    entityId: string,
    baseRevision: number,
    payload: Operation['payload'],
    mutationId = uuid(),
  ): Operation {
    const prior = snapshot.operations
      .filter((o) => o.entityId === entityId && isUnsynced(o))
      .at(-1);
    return operationSchema.parse({
      id: mutationId,
      ownerId: profile.id,
      entityId,
      kind,
      baseRevision,
      payload,
      createdAt: stamp(),
      dependencies: prior ? [prior.id] : [],
      attempts: 0,
      status: 'pending',
      error: null,
    });
  }
  async function saveSession(session: WorkoutSession, operation: Operation) {
    const parsed = parseSession(session);
    await persist(
      {
        ...snapshot.data,
        // Replaced where it is: moving it to the end would renumber every row behind it in the cache.
        sessions: snapshot.data.sessions.some((s) => s.id === parsed.id)
          ? snapshot.data.sessions.map((s) => (s.id === parsed.id ? parsed : s))
          : [...snapshot.data.sessions, parsed],
      },
      [...snapshot.operations, operation],
    );
  }
  const markOperation = (id: string, patch: (o: Operation) => Operation) =>
    persistOperations(snapshot.operations.map((o) => (o.id === id ? patch(o) : o)));

  /** One pass over the queue: oldest first, an operation waits for the ones it depends on, and one failure stops nothing else. */
  async function sendPending(): Promise<'done' | 'paused' | 'offline' | 'storage'> {
    let outcome: 'done' | 'paused' | 'offline' | 'storage' = 'done';
    for (const queued of snapshot.operations.filter((o) => o.status === 'pending')) {
      if (closed) return outcome;
      const operation = snapshot.operations.find((o) => o.id === queued.id);
      if (!operation || operation.status !== 'pending') continue;
      if (snapshot.operations.some((o) => operation.dependencies.includes(o.id) && isUnsynced(o)))
        continue;
      if ((retryAt.get(operation.id) ?? 0) > clock()) continue;
      try {
        // The server may already hold it from an earlier pass whose record failed: only the record is retried then.
        if (!accepted.has(operation.id)) await transport.send(operation);
      } catch (error) {
        const failure = error as { code?: string; message?: string; status?: number };
        const kind = classifyOperationFailure(failure);
        if (kind === 'auth') {
          notify({ authPaused: true });
          return 'paused';
        }
        try {
          await serialize(() =>
            markOperation(operation.id, (o) => ({
              ...o,
              attempts: o.attempts + 1,
              status: kind === 'retry' ? 'pending' : kind,
              error: failure.message ?? 'Could not sync',
            })),
          );
        } catch (writeError) {
          // The failure could not be written down: a storage problem, not a network one. The operation is tried again.
          notify({ error: (writeError as Error).message || 'Could not save' });
          return 'storage';
        }
        if (kind === 'retry') {
          retryAt.set(
            operation.id,
            clock() + retryDelaySeconds(operation.attempts, random()) * 1000,
          );
          outcome = 'offline';
        }
        continue;
      }
      accepted.add(operation.id);
      try {
        await serialize(() =>
          markOperation(operation.id, (o) => ({ ...o, status: 'synced', error: null })),
        );
      } catch (error) {
        // The server has it and the phone could not write that down: a storage problem, not a network one. Nothing
        // is counted against the operation, the member is not shown offline, and the pass stops until the disk works.
        notify({ error: (error as Error).message || 'Could not save' });
        return 'storage';
      }
      accepted.delete(operation.id);
      retryAt.delete(operation.id);
      notify({ authPaused: false });
    }
    return outcome;
  }
  async function mergeRemote() {
    const remote = await transport.load();
    const loadedAt = stamp();
    await serialize(async () => {
      const unsynced = new Set(snapshot.operations.filter(isUnsynced).map((o) => o.entityId));
      const merged = {
        ...remote,
        sessions: [
          ...remote.sessions
            .filter((s) => !unsynced.has(s.id))
            .map((s) => ({
              ...s,
              restDeadline:
                snapshot.data.sessions.find((old) => old.id === s.id)?.restDeadline ?? null,
            })),
          ...snapshot.data.sessions.filter((s) => unsynced.has(s.id)),
        ],
        programmes: [
          ...remote.programmes.filter((p) => !unsynced.has(p.id)),
          ...snapshot.data.programmes.filter((p) => unsynced.has(p.id)),
        ],
      };
      try {
        // The time goes in the same write as the copy it dates, and is shown only once that write is acknowledged.
        await persist(
          reflectOperations(merged, snapshot.operations),
          snapshot.operations,
          draftsWithLoadTime(snapshot.drafts, loadedAt),
        );
      } catch (error) {
        // The server answered; the phone could not keep the copy. That is a storage problem, not an offline one.
        notify({
          offline: false,
          authPaused: false,
          error: (error as Error).message || 'Could not save',
        });
        return;
      }
      notify({ offline: false, authPaused: false, lastLoadedAt: loadedAt });
    });
  }

  function setDayArchived(programmeId: string, dayId: string, archive: boolean) {
    return serialize(async () => {
      const old = snapshot.data.programmes.find((p) => p.id === programmeId);
      if (!old) throw new Error('Programme not found');
      if (old.archived) throw new Error('Restore the programme before editing it');
      const day = old.days.find((d) => d.id === dayId);
      if (!day) throw new Error('Day not found');
      if (isArchivedDay(day) === archive)
        throw new Error(archive ? 'The day is already archived' : 'The day is not archived');
      const next = {
        ...old,
        days: old.days.map((d) => {
          if (d.id !== dayId) return d;
          const { archived: _archived, ...rest } = d;
          return archive ? { ...rest, archived: true } : rest;
        }),
        version: old.version + 1,
        updatedAt: stamp(),
      };
      const today = localDateAt(new Date(clock()), profile.timezone);
      await persist(
        {
          ...snapshot.data,
          programmes: snapshot.data.programmes.map((p) => (p.id === programmeId ? next : p)),
          occurrences: archive
            ? snapshot.data.occurrences.map((o) =>
                o.programmeId === programmeId &&
                o.dayId === dayId &&
                o.status === 'pending' &&
                o.date >= today
                  ? { ...o, status: 'cancelled' as const, revision: o.revision + 1 }
                  : o,
              )
            : snapshot.data.occurrences,
        },
        [
          ...snapshot.operations,
          op(archive ? 'day.archive' : 'day.restore', programmeId, old.version, { dayId }),
        ],
      );
    });
  }

  const store = {
    get profile() {
      return profile;
    },
    getSnapshot: () => snapshot,
    /** For queues that send on their own (the gym outbox): resolves only while the signed-in account is this member. */
    assertSignedIn: () =>
      // Fails closed: a transport that cannot say who is signed in never lets another queue send.
      transport.assertOwner ? transport.assertOwner() : Promise.reject(new AccountChangedError()),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Loads the cache and opens the store. A caller that must not wait for the network passes `awaitSync: false`. */
    async initialize({ awaitSync = true }: { awaitSync?: boolean } = {}) {
      const saved = await cache.read();
      if (saved) {
        // A cache written before recipes and favourites existed has neither: start them empty.
        saved.data = { ...emptyMemberData(), ...saved.data };
        saved.data.sessions = saved.data.sessions.map((s) => parseSession(s));
        if (
          saved.data.sessions.some((s) => s.ownerId !== profile.id) ||
          saved.operations.some((o) => o.ownerId !== profile.id)
        )
          throw new Error('Account cache mismatch');
        saved.data.programmes = saved.data.programmes.map((p) => programmeSchema.parse(p));
        const operations = saved.operations.map((o) =>
          operationSchema.parse({ ...o, status: o.status === 'syncing' ? 'pending' : o.status }),
        );
        notify({ ...saved, operations, lastLoadedAt: readLastLoaded(saved.drafts ?? {}) });
      }
      notify({ ready: true });
      const first = store.sync();
      if (awaitSync) await first;
    },
    /**
     * Sends the queue, then reloads. A member asking (Sync now, back in the app, a screen that needs the server) overrides
     * the backoff (also when one that kept it is running: it then runs after); the timer passes `respectBackoff`.
     */
    sync(options: { respectBackoff?: boolean } = {}): Promise<void> {
      if (closed) return Promise.resolve();
      if (syncing) return options.respectBackoff ? syncing : syncing.then(() => store.sync());
      syncing = (async () => {
        notify({ syncing: true });
        try {
          // Network calls do not hold the local mutation queue or delay Log set.
          if (!options.respectBackoff) retryAt.clear();
          const outcome = await sendPending();
          if (outcome === 'paused' || outcome === 'storage' || closed) return;
          if (outcome === 'offline') {
            notify({ offline: true });
            return;
          }
          await mergeRemote();
        } catch (error) {
          if (classifyOperationFailure(error as { code?: string }) === 'auth')
            notify({ authPaused: true });
          else notify({ offline: true });
        } finally {
          notify({ syncing: false });
          syncing = undefined;
        }
      })();
      return syncing;
    },
    /** Operations that need the member's decision: a conflict, or a rejection that is not retried. */
    reviewItems(): ReviewItem[] {
      return snapshot.operations.filter(isReview).map((o) => ({
        id: o.id,
        entityId: o.entityId,
        kind: o.kind,
        status: o.status as 'conflict' | 'rejected',
        error: o.error,
        createdAt: o.createdAt,
      }));
    },
    /** Keep the server's version: drop this operation and everything queued behind it, then reload (explicit, never automatic). */
    discardLocal(operationId: string) {
      return serialize(async () => {
        const target = snapshot.operations.find((o) => o.id === operationId);
        if (!target || !isReview(target)) throw new Error('Nothing to review');
        const dropped = new Set([operationId]);
        for (let grew = true; grew; ) {
          grew = false;
          for (const o of snapshot.operations)
            if (!dropped.has(o.id) && o.dependencies.some((d) => dropped.has(d))) {
              dropped.add(o.id);
              grew = true;
            }
        }
        const gone = snapshot.operations.filter((o) => dropped.has(o.id));
        const operations = snapshot.operations.filter((o) => !dropped.has(o.id));
        const droppedSets = new Set(gone.filter((o) => o.kind === 'set.commit').map((o) => o.id));
        const startsHere = gone.some((o) => o.kind === 'session.create');
        const sessions = snapshot.data.sessions
          .filter((s) => !(startsHere && s.id === target.entityId))
          .map((s) =>
            s.id === target.entityId
              ? {
                  ...s,
                  sets: s.sets.filter((set) => !droppedSets.has(set.mutationId)),
                  // Back to the revision the first dropped command was written against, so the next one is not stale.
                  revision: Math.min(
                    s.revision,
                    ...gone.filter((o) => o.entityId === s.id).map((o) => o.baseRevision),
                  ),
                }
              : s,
          );
        gone.forEach((o) => {
          retryAt.delete(o.id);
          accepted.delete(o.id);
        });
        await persist(reflectOperations({ ...snapshot.data, sessions }, operations), operations);
      }).then(() => store.sync());
    },
    /** After the member resolved the cause (for example finished the other workout), send a reviewed operation again. */
    retryOperation(operationId: string) {
      return serialize(async () => {
        const target = snapshot.operations.find((o) => o.id === operationId);
        if (!target || !isReview(target)) throw new Error('Nothing to review');
        retryAt.delete(operationId);
        await markOperation(operationId, (o) => ({ ...o, status: 'pending', error: null }));
      }).then(() => store.sync());
    },
    /**
     * Keep mine, as a reviewed new correction (PRD 20.3): after the member has seen the server's version, the reviewed operation
     * (a same-set edit or delete, a workout finish) is written again on the server's current revision, under a new operation id, and
     * the work queued behind it follows. Never automatic. Throws `CorrectionRefusedError` (Keep server only) when the server's
     * version cannot take it, and the load's own error when the server cannot be reached; nothing is rewritten then.
     */
    async applyAsCorrection(operationId: string) {
      const reviewed = () => snapshot.operations.find((o) => o.id === operationId);
      const first = reviewed();
      if (!first || !isReview(first)) throw new Error('Nothing to review');
      let remote: MemberData;
      try {
        remote = await transport.load();
      } catch (error) {
        if (classifyOperationFailure(error as { code?: string; status?: number }) === 'auth')
          notify({ authPaused: true });
        else notify({ offline: true });
        throw error;
      }
      await serialize(async () => {
        const target = reviewed();
        if (!target || !isReview(target)) throw new Error('Nothing to review');
        const server = remote.sessions.find((s) => s.id === target.entityId) ?? null;
        const result = rebaseReviewedOperation(snapshot.operations, operationId, server, uuid);
        if (!result.ok) throw new CorrectionRefusedError(result.reason);
        if (!refusedForStaleBase(target)) throw new CorrectionRefusedError('not-stale');
        retryAt.delete(operationId);
        accepted.delete(operationId);
        await persist(
          reflectOperations(
            shiftLocalWorkout(snapshot.data, target.entityId, result),
            result.operations,
          ),
          result.operations,
        );
      });
      await store.sync();
    },
    /** The exercise to suggest after a set, inside a superset (PRD 7.3). Only a suggestion: any exercise can be logged. */
    nextInstance(sessionId: string, loggedInstanceId: string): string | null {
      const session = snapshot.data.sessions.find((s) => s.id === sessionId);
      if (!session) return null;
      const rest = session.instances.find((i) => i.id === loggedInstanceId)?.prescription
        ?.restSeconds;
      return nextInstanceAfterSet(
        supersetInstances(session, loggedInstanceId, rest ?? UNPLANNED_REST_SECONDS),
        liveSetCounts(session.sets),
        loggedInstanceId,
      );
    },
    startWorkout(name: string, day?: PlanDay, programme?: Programme, occurrence?: Occurrence) {
      return serialize(async () => {
        const active = snapshot.data.sessions.find(
          (s) => s.status === 'in_progress' && !s.deletedAt,
        );
        if (active) return active.id;
        const now = stamp();
        const id = uuid();
        if (
          occurrence &&
          (!canLinkOccurrence(occurrence, now, id) ||
            occurrence.sessionId ||
            occurrence.programmeId !== programme?.id ||
            occurrence.dayId !== day?.id)
        )
          throw new Error('Occurrence unavailable');
        const session = parseSession({
          id,
          ownerId: profile.id,
          name,
          programmeId: programme?.id ?? null,
          dayId: day?.id ?? null,
          occurrenceId: occurrence?.id ?? null,
          startedAt: now,
          endedAt: null,
          timezone: profile.timezone,
          localDate: localDateAt(now, profile.timezone),
          status: 'in_progress',
          revision: 1,
          instances:
            day?.exercises.map((p) => ({
              id: uuid(),
              exercise: p.exercise,
              prescription: p,
              skipped: false,
            })) ?? [],
          sets: [],
          notes: '',
          pauses: [],
          restDeadline: null,
          deletedAt: null,
          syncState: 'pending',
        });
        await saveSession(
          session,
          op('session.create', id, 0, {
            session,
            ...(occurrence ? { occurrenceRevision: occurrence.revision } : {}),
          }),
        );
        return id;
      });
    },
    updateWorkout(id: string, change: (session: WorkoutSession) => WorkoutSession) {
      return serialize(async () => {
        const current = snapshot.data.sessions.find((s) => s.id === id);
        if (!current || current.status !== 'in_progress') throw new Error('Workout is not active');
        const next = parseSession({
          ...change(current),
          revision: current.revision + 1,
          syncState: 'pending',
        });
        await saveSession(next, op('session.update', id, current.revision, { session: next }));
      });
    },
    logSet(
      sessionId: string,
      input: Omit<PerformedSet, 'id' | 'mutationId' | 'performedAt' | 'revision' | 'deletedAt'>,
      restSeconds: number,
      mutationId = uuid(),
    ) {
      return serialize(async () => {
        // A retried/double-delivered local command is acknowledged once.
        if (snapshot.operations.some((o) => o.id === mutationId)) return;
        const current = snapshot.data.sessions.find((s) => s.id === sessionId);
        if (!current || current.status !== 'in_progress') throw new Error('Workout is not active');
        const instance = current.instances.find((i) => i.id === input.instanceId);
        if (!instance) throw new Error('Exercise not found');
        const at = clock();
        // The second half of a double tap: the same set again, a moment after the first was acknowledged.
        if (isDoubleTap(lastCommit?.sessionId === sessionId ? lastCommit : null, input, at)) return;
        const set = performedSetSchema.parse({
          ...input,
          id: uuid(),
          mutationId,
          performedAt: new Date(at).toISOString(),
          revision: 1,
          deletedAt: null,
        });
        validateSetForExercise(set, instance.exercise);
        const sets = [...current.sets, set];
        const rest = restSecondsForCommit(
          supersetInstances(current, input.instanceId, restSeconds),
          liveSetCounts(sets),
          input.instanceId,
        );
        const next = {
          ...current,
          sets,
          revision: current.revision + 1,
          syncState: 'pending' as const,
          restDeadline: restAfterCommit(at, rest),
        };
        await saveSession(next, op('set.commit', sessionId, current.revision, { set }, mutationId));
        // From the moment the member was told it is saved, not from the tap: a slow write must not widen the window.
        lastCommit = { sessionId, input, committedAtMs: clock() };
      });
    },
    finishWorkout(id: string, discard = false, notes = '') {
      return serialize(async () => {
        const current = snapshot.data.sessions.find((s) => s.id === id);
        if (!current || current.status !== 'in_progress') throw new Error('Workout is not active');
        if (!discard && !current.sets.some((s) => !s.deletedAt))
          throw new Error('Log a set before finishing');
        const endedAt = stamp();
        const status = discard ? ('discarded' as const) : ('completed' as const);
        const next = {
          ...current,
          endedAt,
          status,
          notes,
          restDeadline: null,
          revision: current.revision + 1,
          syncState: 'pending' as const,
          pauses: current.pauses.map((p) => (p.endedAt ? p : { ...p, endedAt })),
        };
        await saveSession(
          next,
          op('session.finish', id, current.revision, { status, endedAt, notes }),
        );
      });
    },
    editSet(sessionId: string, nextSet: PerformedSet) {
      return serialize(async () => {
        const current = snapshot.data.sessions.find((s) => s.id === sessionId && !s.deletedAt);
        const old = current?.sets.find((s) => s.id === nextSet.id && !s.deletedAt);
        const instance = current?.instances.find((i) => i.id === nextSet.instanceId);
        if (!current || !old || !instance) throw new Error('Set not found');
        const set = performedSetSchema.parse({ ...nextSet, revision: old.revision + 1 });
        validateSetForExercise(set, instance.exercise);
        // Changing a set ends the tap before it, as removing one does.
        lastCommit = null;
        await saveSession(
          {
            ...current,
            sets: current.sets.map((s) => (s.id === set.id ? set : s)),
            revision: current.revision + 1,
            syncState: 'pending',
          },
          op('set.edit', sessionId, current.revision, { set, setRevision: old.revision }),
        );
      });
    },
    deleteSet(sessionId: string, setId: string, restore = false) {
      return serialize(async () => {
        const current = snapshot.data.sessions.find((s) => s.id === sessionId && !s.deletedAt);
        const set = current?.sets.find((s) => s.id === setId);
        if (!current || !set) throw new Error('Set not found');
        // Removing a set ends the tap before it: the same values logged next are a new set, not a repeat.
        lastCommit = null;
        if (restore && (!set.deletedAt || clock() - new Date(set.deletedAt).getTime() > 10000))
          throw new Error('Undo window expired');
        const next = { ...set, deletedAt: restore ? null : stamp(), revision: set.revision + 1 };
        await saveSession(
          {
            ...current,
            sets: current.sets.map((s) => (s.id === setId ? next : s)),
            revision: current.revision + 1,
            syncState: 'pending',
          },
          op(restore ? 'set.restore' : 'set.delete', sessionId, current.revision, {
            setId,
            setRevision: set.revision,
          }),
        );
      });
    },
    /**
     * The explicit correction of a completed workout's start, end and pauses (PRD 8.1). Set edits and deletions never move a
     * workout's times; this is the only way to. The sets and their times stay as they are.
     */
    correctWorkoutTimes(id: string, change: TimeCorrection) {
      return serialize(async () => {
        const current = snapshot.data.sessions.find((s) => s.id === id);
        if (!current) throw new Error('Workout not found');
        const occurrence = current.occurrenceId
          ? (snapshot.data.occurrences.find((o) => o.id === current.occurrenceId) ?? null)
          : null;
        const problem = timeCorrectionProblem(current, change, stamp(), occurrence);
        if (problem) throw new Error(problem);
        const startedAt = new Date(change.startedAt).toISOString();
        const endedAt = new Date(change.endedAt).toISOString();
        const pauses = (change.pauses ?? current.pauses).map((p) => ({
          startedAt: new Date(p.startedAt).toISOString(),
          endedAt: p.endedAt === null ? null : new Date(p.endedAt).toISOString(),
        }));
        const next = parseSession({
          ...current,
          startedAt,
          endedAt,
          localDate: localDateAt(startedAt, current.timezone),
          pauses,
          revision: current.revision + 1,
          syncState: 'pending',
        });
        await saveSession(
          next,
          op('session.correct', id, current.revision, { startedAt, endedAt, pauses }),
        );
      });
    },
    adjustRest(id: string, seconds: number | null) {
      return serialize(async () => {
        await persist({
          ...snapshot.data,
          sessions: snapshot.data.sessions.map((s) =>
            s.id === id ? { ...s, restDeadline: adjustRest(s.restDeadline, clock(), seconds) } : s,
          ),
        });
      });
    },
    deleteWorkout(id: string, restore = false) {
      return serialize(async () => {
        const current = snapshot.data.sessions.find((s) => s.id === id);
        if (!current || current.status !== 'completed')
          throw new Error('Completed workout required');
        if (
          restore &&
          (!current.deletedAt || clock() - new Date(current.deletedAt).getTime() > 10000)
        )
          throw new Error('Undo window expired');
        await saveSession(
          {
            ...current,
            deletedAt: restore ? null : stamp(),
            revision: current.revision + 1,
            syncState: 'pending',
          },
          op(restore ? 'session.restore' : 'session.delete', id, current.revision, {}),
        );
      });
    },
    saveProgramme(programme: Programme) {
      return serialize(async () => {
        const old = snapshot.data.programmes.find((p) => p.id === programme.id);
        const next = programmeSchema.parse({
          ...programme,
          version: (old?.version ?? 0) + 1,
          updatedAt: stamp(),
        });
        const data = {
          ...snapshot.data,
          programmes: [
            ...snapshot.data.programmes
              .filter((p) => p.id !== next.id)
              .map((p) => (next.current ? { ...p, current: false } : p)),
            next,
          ],
        };
        await persist(data, [
          ...snapshot.operations,
          op('programme.save', next.id, old?.version ?? 0, { programme: next }),
        ]);
      });
    },
    archiveProgramme(id: string) {
      return serialize(async () => {
        const old = snapshot.data.programmes.find((p) => p.id === id);
        if (!old) throw new Error('Programme not found');
        const next = {
          ...old,
          archived: true,
          current: false,
          version: old.version + 1,
          updatedAt: stamp(),
        };
        const today = localDateAt(new Date(clock()), profile.timezone);
        await persist(
          {
            ...snapshot.data,
            programmes: snapshot.data.programmes.map((p) => (p.id === id ? next : p)),
            occurrences: snapshot.data.occurrences.map((o) =>
              o.programmeId === id && o.status === 'pending' && o.date >= today
                ? { ...o, status: 'cancelled', revision: o.revision + 1 }
                : o,
            ),
          },
          [...snapshot.operations, op('programme.archive', id, old.version, {})],
        );
      });
    },
    /** AP-1: brings an archived programme back as programme.restore. The server does not recreate its cancelled schedule, so neither do we. */
    restoreProgramme(id: string) {
      return serialize(async () => {
        const old = snapshot.data.programmes.find((p) => p.id === id);
        if (!old) throw new Error('Programme not found');
        if (!old.archived) throw new Error('The programme is not archived');
        const next = {
          ...old,
          archived: false,
          current: false,
          version: old.version + 1,
          updatedAt: stamp(),
        };
        await persist(
          {
            ...snapshot.data,
            programmes: snapshot.data.programmes.map((p) => (p.id === id ? next : p)),
          },
          [...snapshot.operations, op('programme.restore', id, old.version, {})],
        );
      });
    },
    /** AP-1: archives (or restores) one plan day as day.archive or day.restore; archiving cancels the day's future pending occurrences. */
    archiveDay(programmeId: string, dayId: string) {
      return setDayArchived(programmeId, dayId, true);
    },
    restoreDay(programmeId: string, dayId: string) {
      return setDayArchived(programmeId, dayId, false);
    },
    saveDraft(key: string, value: unknown) {
      if (isReservedDraftKey(key)) return Promise.reject(new Error('Reserved draft key'));
      return serialize(() =>
        persist(snapshot.data, snapshot.operations, { ...snapshot.drafts, [key]: value }),
      );
    },
    mutateDraft<T>(key: string, change: (current: unknown) => T) {
      if (isReservedDraftKey(key)) return Promise.reject(new Error('Reserved draft key'));
      return serialize(async () => {
        const value = change(snapshot.drafts[key]);
        await persist(snapshot.data, snapshot.operations, { ...snapshot.drafts, [key]: value });
        return value;
      });
    },
    updateProfile(next: Profile) {
      if (next.id !== profile.id) throw new Error('Account mismatch');
      return serialize(async () => {
        await persist(snapshot.data, snapshot.operations, { ...snapshot.drafts, __profile: next });
        profile = { ...next };
        notify({});
      });
    },
    async onlineWrite(work: () => Promise<void>) {
      await work();
      await store.sync();
    },
    /**
     * AP-1: a delete is decided on the server, which cannot see a meal, workout or edit still waiting in this queue. So the queue is
     * sent first, and the delete goes only when nothing is left unsent; otherwise it is refused and nothing is deleted. A conflict
     * or a rejection the member has to look at is not waiting to be sent, so it does not hold a delete up.
     */
    async onlineDelete(work: () => Promise<void>) {
      await store.sync();
      if (snapshot.operations.some((o) => isUnsynced(o) && !isReview(o)))
        throw new Error('Some of your changes have not reached the server yet');
      await store.onlineWrite(work);
    },
    /** Stops sending, waits for a send already in flight to be recorded, then closes the cache. Nothing goes out after it resolves. */
    close() {
      closing ??= (async () => {
        closed = true;
        await syncing?.catch(() => {});
        await serial;
        await cache.close();
      })();
      return closing;
    },
    async clear() {
      await cache.clear();
      notify({ data: emptyMemberData(), operations: [], drafts: {}, lastLoadedAt: null });
    },
  };
  return store;
}
export type MemberStore = ReturnType<typeof createMemberStore>;
