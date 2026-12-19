import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationSchema } from './models.ts';
import {
  applyRelink,
  relinkOutcomeSchema,
  relinkPayloadSchema,
  relinkPreview,
  relinkProblem,
  relinkReasonOf,
  weekBounds,
  type RelinkOccurrence,
} from './relink.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ZONE = 'Asia/Kolkata';
const occ = (n: number, date: string, over: Partial<RelinkOccurrence> = {}): RelinkOccurrence => ({
  id: uuid(n),
  date,
  timezone: ZONE,
  status: 'missed',
  sessionId: null,
  revision: 1,
  ...over,
});
const SESSION = uuid(900);
// Tuesday 13 October 2026, 07:30 in Kolkata.
const STARTED = '2026-10-13T02:00:00.000Z';

test('weekBounds is Monday to Sunday (PRD 1.x: week = Monday-Sunday)', () => {
  assert.deepEqual(weekBounds('2026-10-12'), { from: '2026-10-12', to: '2026-10-18' });
  assert.deepEqual(weekBounds('2026-10-18'), { from: '2026-10-12', to: '2026-10-18' });
  assert.deepEqual(weekBounds('2026-10-19'), { from: '2026-10-19', to: '2026-10-25' });
});

test('relinkProblem: a free, in-window, non-cancelled occurrence is eligible', () => {
  assert.equal(relinkProblem(occ(1, '2026-10-12'), STARTED, SESSION), null);
  assert.equal(relinkProblem(occ(1, '2026-10-13', { status: 'pending' }), STARTED, SESSION), null);
});

test('relinkProblem: each refusal is named, and cancelled outranks the window', () => {
  assert.equal(
    relinkProblem(occ(1, '2026-10-12', { status: 'cancelled' }), STARTED, SESSION),
    'cancelled',
  );
  assert.equal(
    relinkProblem(
      occ(1, '2026-10-12', { status: 'completed', sessionId: uuid(901) }),
      STARTED,
      SESSION,
    ),
    'occupied',
  );
  assert.equal(
    relinkProblem(
      occ(1, '2026-10-12', { status: 'completed', sessionId: SESSION }),
      STARTED,
      SESSION,
    ),
    'same',
  );
  // An occurrence reserved by an active workout is occupied too.
  assert.equal(
    relinkProblem(
      occ(1, '2026-10-12', { status: 'pending', sessionId: uuid(902) }),
      STARTED,
      SESSION,
    ),
    'occupied',
  );
});

test('relinkProblem: the window is the occurrence date to seven days later, in the occurrence zone', () => {
  // Session date is Tuesday 13th.
  assert.equal(relinkProblem(occ(1, '2026-10-06'), STARTED, SESSION), null, '7 days late');
  assert.equal(
    relinkProblem(occ(1, '2026-10-05'), STARTED, SESSION),
    'outside-window',
    '8 days late',
  );
  assert.equal(
    relinkProblem(occ(1, '2026-10-14'), STARTED, SESSION),
    'outside-window',
    'a later day',
  );
  // 23:30 UTC on the 12th is already the 13th in Kolkata: the zone decides, not UTC.
  assert.equal(relinkProblem(occ(1, '2026-10-13'), '2026-10-12T20:30:00.000Z', SESSION), null);
  assert.equal(
    relinkProblem(
      occ(1, '2026-10-13', { timezone: 'Pacific/Honolulu' }),
      '2026-10-13T02:00:00.000Z',
      SESSION,
    ),
    'outside-window',
    'in Honolulu the session is still on the 12th',
  );
});

test('relinkProblem: outside the window outranks occupied (the choices could not help)', () => {
  assert.equal(
    relinkProblem(
      occ(1, '2026-10-01', { status: 'completed', sessionId: uuid(901) }),
      STARTED,
      SESSION,
    ),
    'outside-window',
  );
});

test('applyRelink frees the old occurrence by the delete rule and holds the new one', () => {
  const list = [
    occ(1, '2026-10-12', { status: 'completed', sessionId: SESSION, revision: 3 }),
    occ(2, '2026-10-13'),
    occ(3, '2026-10-14', { status: 'pending' }),
  ];
  const after = applyRelink(list, SESSION, uuid(2), '2026-10-20');
  assert.deepEqual(
    after.map((o) => [o.status, o.sessionId, o.revision]),
    [
      ['missed', null, 4],
      ['completed', SESSION, 2],
      ['pending', null, 1],
    ],
  );
  // Due today or later goes back to pending rather than missed.
  const future = applyRelink(
    [occ(1, '2026-10-20', { status: 'completed', sessionId: SESSION }), occ(2, '2026-10-19')],
    SESSION,
    uuid(2),
    '2026-10-20',
  );
  assert.equal(future[0]?.status, 'pending');
  // The input is not changed.
  assert.equal(list[0]?.status, 'completed');
});

test('applyRelink keeps a cancelled old occurrence cancelled and works for an unscheduled workout', () => {
  const fromNothing = applyRelink([occ(2, '2026-10-13')], SESSION, uuid(2), '2026-10-20');
  assert.equal(fromNothing[0]?.status, 'completed');
  const cancelled = applyRelink(
    [occ(1, '2026-10-12', { status: 'cancelled', sessionId: SESSION }), occ(2, '2026-10-13')],
    SESSION,
    uuid(2),
    '2026-10-20',
  );
  assert.equal(cancelled[0]?.status, 'cancelled');
});

test('relinkPreview: moving between two weeks changes both weeks, and says so', () => {
  const list = [
    occ(1, '2026-10-05', { status: 'completed', sessionId: SESSION }),
    occ(2, '2026-10-06'),
    occ(3, '2026-10-12'),
    occ(4, '2026-10-13'),
  ];
  const preview = relinkPreview(list, SESSION, uuid(4), '2026-10-20');
  assert.equal(preview.sameWeek, false);
  assert.deepEqual(preview.from?.week, { from: '2026-10-05', to: '2026-10-11' });
  assert.deepEqual(preview.from?.before, { completed: 1, due: 2, percent: 50 });
  assert.deepEqual(preview.from?.after, { completed: 0, due: 2, percent: 0 });
  assert.deepEqual(preview.to.week, { from: '2026-10-12', to: '2026-10-18' });
  assert.deepEqual(preview.to.before, { completed: 0, due: 2, percent: 0 });
  assert.deepEqual(preview.to.after, { completed: 1, due: 2, percent: 50 });
});

test('relinkPreview: within one week the one week is reported once, and a workout with no day has no source', () => {
  const same = relinkPreview(
    [occ(1, '2026-10-12', { status: 'completed', sessionId: SESSION }), occ(2, '2026-10-13')],
    SESSION,
    uuid(2),
    '2026-10-20',
  );
  assert.equal(same.sameWeek, true);
  assert.deepEqual(same.to.before, { completed: 1, due: 2, percent: 50 });
  assert.deepEqual(same.to.after, { completed: 1, due: 2, percent: 50 });
  const unscheduled = relinkPreview([occ(2, '2026-10-13')], SESSION, uuid(2), '2026-10-20');
  assert.equal(unscheduled.from, null);
  assert.deepEqual(unscheduled.to.after, { completed: 1, due: 1, percent: 100 });
});

test('relinkPreview: a week with nothing due reads null, and a future week does not count', () => {
  const preview = relinkPreview(
    [occ(1, '2026-10-26', { status: 'pending' }), occ(2, '2026-10-27', { status: 'pending' })],
    SESSION,
    uuid(2),
    '2026-10-20',
  );
  assert.equal(preview.to.before, null);
  assert.equal(preview.to.after, null);
});

test('relinkPreview refuses a target the workout may not take', () => {
  assert.throws(
    () => relinkPreview([occ(1, '2026-10-12')], SESSION, uuid(404), '2026-10-20'),
    /not found/i,
  );
});

test('the payload takes the occurrence and its revision and nothing else', () => {
  assert.ok(
    relinkPayloadSchema.safeParse({ occurrenceId: uuid(2), occurrenceRevision: 3 }).success,
  );
  for (const bad of [
    {},
    { occurrenceId: uuid(2) },
    { occurrenceId: 'x', occurrenceRevision: 3 },
    { occurrenceId: uuid(2), occurrenceRevision: 0 },
    { occurrenceId: uuid(2), occurrenceRevision: 1.5 },
    { occurrenceId: uuid(2), occurrenceRevision: 3, extra: 1 },
  ])
    assert.equal(relinkPayloadSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

test('the outcome carries both weeks as the server recomputed them', () => {
  const outcome = {
    id: SESSION,
    revision: 5,
    fromOccurrenceId: uuid(1),
    toOccurrenceId: uuid(2),
    weeks: [
      { from: '2026-10-05', to: '2026-10-11', adherence: { completed: 0, due: 2, percent: '0' } },
      { from: '2026-10-12', to: '2026-10-18', adherence: null },
    ],
  };
  assert.ok(relinkOutcomeSchema.safeParse(outcome).success);
  assert.equal(relinkOutcomeSchema.safeParse({ ...outcome, weeks: [] }).success, false);
  assert.equal(
    relinkOutcomeSchema.safeParse({ ...outcome, weeks: [...outcome.weeks, outcome.weeks[0]] })
      .success,
    false,
    'at most two weeks are affected',
  );
  assert.equal(
    relinkOutcomeSchema.safeParse({ ...outcome, fromOccurrenceId: null }).success,
    true,
    'an unscheduled workout has no old day',
  );
});

test('session.relink is a queued command kind', () => {
  const op = {
    id: uuid(10),
    ownerId: uuid(11),
    entityId: SESSION,
    kind: 'session.relink',
    baseRevision: 2,
    payload: { occurrenceId: uuid(2), occurrenceRevision: 1 },
    createdAt: '2026-10-20T06:00:00.000Z',
    dependencies: [],
    attempts: 0,
    status: 'pending',
    error: null,
  };
  assert.ok(operationSchema.safeParse(op).success);
});

test('relinkReasonOf names the refusal from the words the server gives (the screen shows its own, translated)', () => {
  // These are the messages private.apply_session_relink raises (supabase/migrations/20261221090000_ap2_session_relink.sql).
  const cases: [string | null, string][] = [
    ['That planned day already has a workout; review the choices', 'occupied'],
    ['The planned day changed; review the days', 'changed'],
    ['Workout changed; review current version', 'changed'],
    ['A cancelled day cannot take a workout', 'cancelled'],
    ["The workout is outside that planned day's window", 'outside-window'],
    ['The workout is already on that day', 'same'],
    ['Completed workout required', 'not-completed'],
    ['Workout not found', 'not-found'],
    ['Planned day not found', 'not-found'],
    ['Invalid payload', 'unknown'],
    [null, 'unknown'],
    ['', 'unknown'],
  ];
  for (const [text, reason] of cases) assert.equal(relinkReasonOf(text), reason, String(text));
});
