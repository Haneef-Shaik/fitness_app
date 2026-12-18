import { randomUUID } from 'node:crypto';
import { applyOk, GLOBAL_BENCH, localDate, operation } from './plans-harness.mjs';

// Envelopes for the live-logging suites (verify-logging, verify-set-merge): a workout start, a set commit and a started
// workout. They build what the phone's outbox sends; they never touch a database themselves.

export const exercise = {
  id: GLOBAL_BENCH,
  version: 1,
  name: 'Bench',
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Barbell',
  primaryMuscles: ['Chest'],
  secondaryMuscles: [],
  instructions: '',
  aliases: [],
  ownerId: null,
  archived: false,
};

/** A session.create envelope for `member` (in the member's own time zone) and its first instance id. */
export function startOp(member, startedAt = new Date()) {
  const id = randomUUID();
  const instanceId = randomUUID();
  const row = {
    id,
    ownerId: member.id,
    name: 'MB-3 chest day',
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    status: 'in_progress',
    startedAt: startedAt.toISOString(),
    localDate: localDate(member.timezone, startedAt),
    timezone: member.timezone,
    sets: [],
    instances: [{ id: instanceId, exercise, prescription: null, skipped: false }],
    pauses: [],
  };
  return { op: operation(member, 'session.create', id, 0, { session: row }), id, instanceId };
}

/** A set.commit envelope: a new set (fresh id) on an instance of the workout, written against `base`. */
export function setOp(member, sessionId, instanceId, base, overrides = {}, dependencies = []) {
  const op = operation(member, 'set.commit', sessionId, base, {}, dependencies);
  op.payload = {
    set: {
      id: randomUUID(),
      mutationId: op.id,
      instanceId,
      reps: 8,
      loadKg: 80,
      durationSeconds: null,
      distanceMetres: null,
      rpe: null,
      rir: null,
      type: 'working',
      notes: '',
      performedAt: new Date().toISOString(),
      deletedAt: null,
      ...overrides,
    },
  };
  return op;
}

/** A started workout for `member`; returns its ids (the workout is at revision 1). */
export async function startedWorkout(h, member) {
  const s = startOp(member);
  await applyOk(h, member, s.op);
  return s;
}
