import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import {
  addDays,
  adminRows,
  apply,
  applyOk,
  buildProgramme,
  code,
  localDate,
  message,
  operation,
} from './plans-harness.mjs';

// AP-2.relink: what the schedule fixture's relink steps and the relink suite share. A relink is read-then-write on purpose: the
// command's base revisions are the ones the member saw, so a helper reads the current rows and sends them.

/** The Monday of the week holding an ISO date (the PRD's week is Monday to Sunday). */
export function mondayOf(date) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

/** The session.relink envelope. */
export const relinkOperation = (
  member,
  sessionId,
  baseRevision,
  occurrenceId,
  occurrenceRevision,
) =>
  operation(member, 'session.relink', sessionId, baseRevision, {
    occurrenceId,
    occurrenceRevision,
  });

/** Reads both rows now and sends the command with their revisions, the way a member who has just looked at the days would. */
export async function relinkNow(h, member, sessionId, occurrenceId) {
  const [session] = await adminRows(h, 'workout_sessions', `id=eq.${sessionId}`);
  const [occurrence] = await adminRows(h, 'schedule_occurrences', `id=eq.${occurrenceId}`);
  assert.ok(session && occurrence, 'relinkNow: the session and the occurrence exist');
  return apply(
    h,
    member,
    relinkOperation(member, sessionId, session.revision, occurrenceId, occurrence.revision),
  );
}

/**
 * Asserts the refusal's SQLSTATE and machine-readable hint. A 40001 is the app's "409": the outbox classifies it as a conflict
 * (classifyOperationFailure), which is what shows the member the review choices. PostgREST itself answers it with HTTP 500.
 */
export function assertRefusal(out, sqlstate, hint, why) {
  assert.equal(out.ok, false, `${why}: should be refused`);
  assert.equal(code(out), sqlstate, `${why}: ${brief(out)} ${message(out)}`);
  if (hint) assert.equal(out.data?.hint, hint, `${why}: hint`);
}

/** The week entry (from the command's result) holding `date`. */
export const weekHolding = (outcome, date) =>
  outcome.weeks.find((w) => w.from <= date && date <= w.to) ??
  assert.fail(`no week holds ${date}: ${JSON.stringify(outcome.weeks)}`);

/** A plan with one day, a seeded occurrence and finished sessions: the bits a relink needs. */
export function workoutKit(h, member) {
  const read = (path) => h.call(path, { token: member.token });
  const planFor = async (options) => {
    const plan = await buildProgramme(h, member, options);
    const row = (await read(`/rest/v1/programmes?id=eq.${plan.programmeId}`)).data[0];
    const rx = row.days.find((d) => d.id === plan.dayId).exercises[0];
    return {
      ...plan,
      instance: { id: randomUUID(), exercise: rx.exercise, prescription: rx, skipped: false },
    };
  };
  const seedOccurrence = async (
    plan,
    { date, zone = 'Asia/Kolkata', status = 'missed', dayId = plan.dayId },
  ) => {
    const id = randomUUID();
    const out = await h.call('/rest/v1/schedule_occurrences', {
      method: 'POST',
      admin: true,
      body: {
        id,
        owner_id: member.id,
        programme_id: plan.programmeId,
        day_id: dayId,
        local_date: date,
        timezone: zone,
        status,
      },
    });
    assert.equal(out.ok, true, `seeding an occurrence: ${brief(out)}`);
    return id;
  };
  const sessionRow = async (id) =>
    (await adminRows(h, 'workout_sessions', `id=eq.${id}`))[0] ?? assert.fail(`no session ${id}`);
  const occurrenceRow = async (id) =>
    (await adminRows(h, 'schedule_occurrences', `id=eq.${id}`))[0] ??
    assert.fail(`no occurrence ${id}`);
  const start = async (
    plan,
    { sessionId = randomUUID(), startedAt, zone = 'Asia/Kolkata', occurrenceId = null },
  ) => {
    const session = {
      id: sessionId,
      ownerId: member.id,
      name: 'Chest day',
      programmeId: plan.programmeId,
      dayId: plan.dayId,
      occurrenceId,
      status: 'in_progress',
      startedAt: startedAt.toISOString(),
      localDate: localDate(zone, startedAt),
      timezone: zone,
      sets: [],
      instances: [plan.instance],
      pauses: [],
    };
    const payload = { session };
    if (occurrenceId) payload.occurrenceRevision = (await occurrenceRow(occurrenceId)).revision;
    const out = await apply(h, member, operation(member, 'session.create', sessionId, 0, payload));
    return { out, sessionId };
  };
  const finish = async (plan, sessionId, status = 'completed') => {
    let row = await sessionRow(sessionId);
    if (status === 'completed') {
      const performedAt = new Date(Date.parse(row.started_at) + 5 * 60_000).toISOString();
      const op = operation(member, 'set.commit', sessionId, row.revision, {});
      op.payload = {
        set: {
          id: randomUUID(),
          mutationId: op.id,
          instanceId: plan.instance.id,
          reps: 8,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: 'working',
          notes: '',
          performedAt,
          deletedAt: null,
        },
      };
      await applyOk(h, member, op);
      row = await sessionRow(sessionId);
    }
    const endedAt = new Date(Date.parse(row.started_at) + 30 * 60_000).toISOString();
    return apply(
      h,
      member,
      operation(member, 'session.finish', sessionId, row.revision, { status, endedAt, notes: '' }),
    );
  };
  /** A finished workout on a given day, linked to an occurrence or not. */
  const finished = async (plan, { startedAt, occurrenceId = null }) => {
    const { out, sessionId } = await start(plan, { startedAt, occurrenceId });
    assert.equal(out.ok, true, `start: ${brief(out)} ${message(out)}`);
    const done = await finish(plan, sessionId);
    assert.equal(done.ok, true, `finish: ${brief(done)} ${message(done)}`);
    return sessionId;
  };
  return { planFor, seedOccurrence, sessionRow, occurrenceRow, start, finish, finished };
}
