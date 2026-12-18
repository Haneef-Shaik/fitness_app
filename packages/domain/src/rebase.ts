import type { Operation, PerformedSet, WorkoutSession } from './models.ts';

// MB-3.merge (PRD 20.3): "apply a reviewed new correction". A same-set edit or delete, or a workout finish, that the server
// refused for a stale revision is not sent again unchanged (it would fail the same way). After the member has reviewed the server's
// current state, the operation is written again against it: a new operation id, the server's workout revision, and the server's
// revision of the set. The operations queued behind it keep their order, their dependency on it and their distance from it.
// Pure: nothing here reads or writes a store, a clock or the network.

/** What a rebase needs of the server's workout: its revision, whether it is still open, and each set's revision. */
export type ServerWorkoutState = Pick<WorkoutSession, 'revision' | 'status' | 'deletedAt'> & {
  sets: readonly Pick<PerformedSet, 'id' | 'revision' | 'deletedAt'>[];
};
/** Why a reviewed operation cannot be applied on the server's version: the member's only choice is Keep server. */
export type RebaseRefusal =
  | 'unsupported' // not a workout operation that a new base can repair
  | 'workout-missing' // the server has no such workout (it is not loaded, or was removed)
  | 'workout-closed' // the server's workout is finished, discarded or deleted
  | 'set-missing' // the server has no such set
  | 'set-state'; // the server already has the set deleted

export type RebaseResult =
  | {
      ok: true;
      /** The whole queue, with the reviewed operation and everything behind it on the same workout rewritten. */
      operations: Operation[];
      /** The id the reviewed operation now has. */
      operationId: string;
      /** How far the workout's revision moved: add it to the local copy's revision. */
      revisionShift: number;
      /** The set the correction concerns and how far its revision moved (0 when no set is involved). */
      set: { id: string; revisionShift: number } | null;
    }
  | { ok: false; reason: RebaseRefusal };

// A restore is not rebased: the server accepts it only within 10 seconds of the delete, so by the time of a review it is Keep server.
const SET_KINDS = new Set<Operation['kind']>(['set.edit', 'set.delete']);
/** Set operations that follow a rebased one on the same set (they shift with it) include a queued restore. */
const SET_FOLLOWERS = new Set<Operation['kind']>(['set.edit', 'set.delete', 'set.restore']);
const WORKOUT_KINDS = new Set<Operation['kind']>(['session.finish', 'session.update']);

/** The set an operation names, if it is a set operation. */
function setOf(operation: Operation): { id: string; revision: number } | null {
  if (!SET_FOLLOWERS.has(operation.kind)) return null;
  const payload = operation.payload as {
    set?: { id?: unknown };
    setId?: unknown;
    setRevision?: unknown;
  };
  const id = operation.kind === 'set.edit' ? payload.set?.id : payload.setId;
  return typeof id === 'string' && typeof payload.setRevision === 'number'
    ? { id, revision: payload.setRevision }
    : null;
}

/** Everything queued behind `rootId`, on the same workout, in queue order: the operations that depend on it, directly or not. */
function dependents(operations: readonly Operation[], root: Operation): Set<string> {
  const behind = new Set<string>([root.id]);
  for (const o of operations)
    if (o.entityId === root.entityId && o.dependencies.some((d) => behind.has(d))) behind.add(o.id);
  return behind;
}

function refusal(
  target: Operation,
  server: ServerWorkoutState,
  named: { id: string; revision: number } | null,
): RebaseRefusal | null {
  if (server.deletedAt !== null) return 'workout-closed';
  if (WORKOUT_KINDS.has(target.kind))
    return server.status === 'in_progress' ? null : 'workout-closed';
  if (named === null) return 'unsupported';
  if (server.status === 'discarded') return 'workout-closed';
  const held = server.sets.find((s) => s.id === named.id);
  if (!held) return 'set-missing';
  return held.deletedAt === null ? null : 'set-state';
}

function withSetRevision(operation: Operation, shift: number): Operation {
  const payload = operation.payload as { set?: Record<string, unknown>; setRevision?: number };
  if (typeof payload.setRevision !== 'number') return operation;
  const set =
    payload.set && typeof payload.set.revision === 'number'
      ? { ...payload.set, revision: payload.set.revision + shift }
      : payload.set;
  return {
    ...operation,
    payload: { ...payload, setRevision: payload.setRevision + shift, ...(set ? { set } : {}) },
  };
}

/**
 * The queue with the reviewed operation `targetId` written against `server`. The reviewed operation gets `newId()`, the server's
 * workout revision (and, for a set, the server's set revision), and goes back to `pending`. Each operation behind it on the same
 * workout depends on the new id, moves by the same revision distance, and, when it concerns the same set, by the same set distance.
 * Nothing else changes, and `operations` itself is never modified.
 */
export function rebaseReviewedOperation(
  operations: readonly Operation[],
  targetId: string,
  server: ServerWorkoutState | null,
  newId: () => string,
): RebaseResult {
  const target = operations.find((o) => o.id === targetId);
  if (!target || !(SET_KINDS.has(target.kind) || WORKOUT_KINDS.has(target.kind)))
    return { ok: false, reason: 'unsupported' };
  if (server === null) return { ok: false, reason: 'workout-missing' };
  const named = setOf(target);
  const why = refusal(target, server, named);
  if (why) return { ok: false, reason: why };
  const held = named ? server.sets.find((s) => s.id === named.id) : undefined;
  const setShift = named && held ? held.revision - named.revision : 0;
  const revisionShift = server.revision - target.baseRevision;
  const operationId = newId();
  const behind = dependents(operations, target);
  const rewritten = operations.map((o) => {
    if (o.id === target.id) {
      return {
        ...withSetRevision(o, setShift),
        id: operationId,
        baseRevision: server.revision,
        attempts: 0,
        status: 'pending' as const,
        error: null,
      };
    }
    if (!behind.has(o.id)) return o;
    const sameSet = named !== null && setOf(o)?.id === named.id;
    const moved = {
      ...o,
      baseRevision: o.baseRevision + revisionShift,
      dependencies: o.dependencies.map((d) => (d === target.id ? operationId : d)),
    };
    return sameSet ? withSetRevision(moved, setShift) : moved;
  });
  return {
    ok: true,
    operations: rewritten,
    operationId,
    revisionShift,
    set: named ? { id: named.id, revisionShift: setShift } : null,
  };
}
