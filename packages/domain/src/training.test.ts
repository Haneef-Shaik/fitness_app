import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  operationSchema,
  type Exercise,
  type PerformedSet,
  type WorkoutSession,
} from './models.ts';
import { previousPerformance } from './calculations.ts';
import {
  exerciseRecordsWireSchema,
  previousOccurrence,
  timeCorrectionProblem,
  trainingRecords,
  trainingSummary,
  trainingSummaryWireSchema,
} from './training.ts';

// Edges of the MB-4 calculators that the shared fixture does not reach, and the explicit time correction (PRD 8.1).
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const exercise = (n: number, patch: Partial<Exercise> = {}): Exercise => ({
  id: uuid(n),
  version: 1,
  name: `Exercise ${n}`,
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Barbell',
  primaryMuscles: ['Chest'],
  secondaryMuscles: ['Triceps'],
  instructions: '',
  aliases: [],
  ownerId: null,
  archived: false,
  ...patch,
});
const set = (n: number, instance: string, patch: Partial<PerformedSet> = {}): PerformedSet => ({
  id: uuid(500 + n),
  mutationId: uuid(600 + n),
  instanceId: instance,
  reps: 8,
  loadKg: 80,
  durationSeconds: null,
  distanceMetres: null,
  rpe: null,
  rir: null,
  type: 'working',
  notes: '',
  performedAt: '2026-10-05T05:35:00Z',
  revision: 1,
  deletedAt: null,
  ...patch,
});
function session(
  n: number,
  exercises: Exercise[],
  sets: PerformedSet[],
  patch: Partial<WorkoutSession> = {},
): WorkoutSession {
  return {
    id: uuid(n),
    ownerId: uuid(1),
    name: 'Workout',
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    startedAt: '2026-10-05T05:30:00Z',
    endedAt: '2026-10-05T06:30:00Z',
    timezone: 'Asia/Kolkata',
    localDate: '2026-10-05',
    status: 'completed',
    revision: 3,
    instances: exercises.map((e, i) => ({
      id: uuid(300 + i),
      exercise: e,
      prescription: null,
      skipped: false,
    })),
    sets,
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'synced',
    ...patch,
  };
}

test('records leave out exercises with nothing to record: assisted and timed work', () => {
  const assisted = exercise(10, { type: 'bodyweight', loadBasis: 'assistance' });
  const timed = exercise(11, { type: 'timed' });
  const s = session(
    20,
    [assisted, timed],
    [set(1, uuid(300), { loadKg: 20 }), set(2, uuid(301), { durationSeconds: 60 })],
  );
  assert.deepEqual(trainingRecords([s]), []);
});
test('a set whose instance is missing from the session counts nowhere', () => {
  const s = session(20, [exercise(10)], [set(1, uuid(399))]);
  assert.deepEqual(trainingRecords([s]), []);
  assert.deepEqual(trainingSummary([s], { from: '2026-10-01', to: '2026-10-31' }).sessions, 0);
});
test('a 0 kg resistance set has a rep record but no max-load or e1RM record', () => {
  const s = session(20, [exercise(10)], [set(1, uuid(300), { loadKg: 0, reps: 15 })]);
  const [r] = trainingRecords([s]);
  assert.equal(r?.maxLoad, null);
  assert.equal(r?.e1rm, null);
  assert.deepEqual(
    r?.volume && r.volume.volumeKgReps,
    0,
    'an eligible zero volume is a value, not null',
  );
  assert.deepEqual(
    r?.repsAtLoad.map((x) => [x.loadKg, x.reps]),
    [[0, 15]],
  );
});
test('a muscle named twice on one exercise is allocated once', () => {
  const s = session(
    20,
    [exercise(10, { primaryMuscles: ['Chest', 'Chest'] })],
    [set(1, uuid(300))],
  );
  assert.deepEqual(trainingSummary([s], { from: '2026-10-05', to: '2026-10-05' }).muscles, [
    { muscle: 'Chest', sessions: 1, workingSets: 1, volumeKgReps: 640 },
  ]);
});
test('previousOccurrence needs a criterion and a valid time', () => {
  assert.throws(
    () => previousOccurrence([], { before: '2026-10-05T05:30:00Z' }),
    /plan day, exercise or muscle/,
  );
  assert.throws(
    () => previousOccurrence([], { before: 'not a time', muscle: 'Chest' }),
    /Invalid time/,
  );
  assert.equal(previousOccurrence([], { before: '2026-10-05T05:30:00Z', muscle: 'Chest' }), null);
});
test('previousOccurrence matches every criterion given, and a session with only deleted sets is no previous work', () => {
  const bench = exercise(10);
  const done = session(20, [bench], [set(1, uuid(300))], { dayId: uuid(90) });
  const emptied = session(21, [bench], [set(2, uuid(300), { deletedAt: '2026-10-06T06:00:00Z' })], {
    startedAt: '2026-10-06T05:30:00Z',
    dayId: uuid(90),
  });
  const before = '2026-10-07T00:00:00Z';
  assert.equal(previousOccurrence([done, emptied], { before, dayId: uuid(90) })?.id, done.id);
  assert.equal(
    previousOccurrence([done], { before, dayId: uuid(90), muscle: 'Back' }),
    null,
    'day and muscle both apply',
  );
  assert.equal(previousOccurrence([done], { before, exerciseId: uuid(11) }), null);
  assert.equal(
    previousOccurrence([done], { before, excludeSessionId: done.id, dayId: uuid(90) }),
    null,
  );
});

// ---------------------------------------------------------------- explicit time correction
const now = '2026-10-10T12:00:00Z';
const done = session(20, [exercise(10)], [set(1, uuid(300))]);
const good = { startedAt: '2026-10-05T04:30:00Z', endedAt: '2026-10-05T06:00:00Z' };
test('a completed session can be corrected to times that end after they start and not in the future', () => {
  assert.equal(timeCorrectionProblem(done, good, now), null);
  assert.equal(
    timeCorrectionProblem(
      done,
      { ...good, pauses: [{ startedAt: '2026-10-05T05:00:00Z', endedAt: '2026-10-05T05:10:00Z' }] },
      now,
    ),
    null,
  );
  assert.equal(
    timeCorrectionProblem(
      done,
      { startedAt: '2026-10-10T11:00:00Z', endedAt: '2026-10-10T12:04:59Z' },
      now,
    ),
    null,
    'five minutes of clock skew',
  );
});
test('a correction is refused for a session that is not completed, or is deleted', () => {
  assert.match(
    timeCorrectionProblem({ ...done, status: 'in_progress' }, good, now) ?? '',
    /Completed workout required/,
  );
  assert.match(
    timeCorrectionProblem({ ...done, status: 'discarded' }, good, now) ?? '',
    /Completed workout required/,
  );
  assert.match(
    timeCorrectionProblem({ ...done, deletedAt: now }, good, now) ?? '',
    /Completed workout required/,
  );
});
test('a correction is refused for bad, reversed, empty or future times', () => {
  assert.match(
    timeCorrectionProblem(done, { ...good, startedAt: 'yesterday' }, now) ?? '',
    /Invalid corrected time/,
  );
  assert.match(
    timeCorrectionProblem(done, { ...good, endedAt: good.startedAt }, now) ?? '',
    /end must be after the start/,
  );
  assert.match(
    timeCorrectionProblem(done, { ...good, endedAt: '2026-10-05T04:00:00Z' }, now) ?? '',
    /end must be after the start/,
  );
  assert.match(
    timeCorrectionProblem(
      done,
      { startedAt: '2026-10-10T11:00:00Z', endedAt: '2026-10-10T12:05:01Z' },
      now,
    ) ?? '',
    /in the future/,
  );
});
test('pauses must be closed and lie inside the corrected time', () => {
  const pause = (startedAt: string, endedAt: string | null) => ({
    ...good,
    pauses: [{ startedAt, endedAt }],
  });
  assert.match(
    timeCorrectionProblem(done, pause('2026-10-05T04:29:00Z', '2026-10-05T05:00:00Z'), now) ?? '',
    /Pauses must lie inside/,
  );
  assert.match(
    timeCorrectionProblem(done, pause('2026-10-05T05:50:00Z', '2026-10-05T06:01:00Z'), now) ?? '',
    /Pauses must lie inside/,
  );
  assert.match(
    timeCorrectionProblem(done, pause('2026-10-05T05:00:00Z', null), now) ?? '',
    /Pauses must lie inside/,
  );
  assert.match(
    timeCorrectionProblem(done, pause('2026-10-05T05:10:00Z', '2026-10-05T05:00:00Z'), now) ?? '',
    /Pauses must lie inside/,
  );
  assert.match(
    timeCorrectionProblem(done, pause('soon', '2026-10-05T05:00:00Z'), now) ?? '',
    /Invalid corrected time/,
  );
});
test("a scheduled session's corrected start stays inside its occurrence's day to seven days late", () => {
  const occurrence = { date: '2026-10-05', timezone: 'Asia/Kolkata' };
  // 2026-10-04T18:29:59Z is 23:59:59 on the 4th in Kolkata; 18:30:00Z is midnight on the 5th.
  assert.match(
    timeCorrectionProblem(
      done,
      { startedAt: '2026-10-04T18:29:59Z', endedAt: '2026-10-04T19:30:00Z' },
      now,
      occurrence,
    ) ?? '',
    /outside the planned day/,
  );
  assert.equal(
    timeCorrectionProblem(
      done,
      { startedAt: '2026-10-04T18:30:00Z', endedAt: '2026-10-04T19:30:00Z' },
      now,
      occurrence,
    ),
    null,
  );
  assert.equal(
    timeCorrectionProblem(
      done,
      { startedAt: '2026-10-09T18:29:59Z', endedAt: '2026-10-09T19:30:00Z' },
      now,
      { ...occurrence, date: '2026-10-03' },
    ),
    null,
    'seven days late',
  );
  assert.match(
    timeCorrectionProblem(
      done,
      { startedAt: '2026-10-09T18:30:00Z', endedAt: '2026-10-09T19:30:00Z' },
      now,
      { ...occurrence, date: '2026-10-02' },
    ) ?? '',
    /outside the planned day/,
  );
});
test('session.correct is an operation kind of the contract', () => {
  assert.ok(operationSchema.shape.kind.options.includes('session.correct'));
});

// ---------------------------------------------------------------- wire shapes
test('the record and summary wire schemas take decimal strings and refuse numbers', () => {
  const record = {
    exerciseId: uuid(10),
    exerciseVersion: 1,
    loadBasis: 'total',
    name: 'Bench',
    e1rmFormula: 'epley.v1',
    maxLoad: {
      sessionId: uuid(20),
      setId: uuid(501),
      performedAt: '2026-10-05T05:31:00+00:00',
      loadKg: '80',
    },
    e1rm: {
      sessionId: uuid(20),
      setId: uuid(501),
      performedAt: '2026-10-05T05:31:00+00:00',
      e1rmKg: '101.333333',
    },
    volume: { volumeKgReps: '1920', sessionId: uuid(20), startedAt: '2026-10-05T05:30:00+00:00' },
    repsAtLoad: [
      {
        sessionId: uuid(20),
        setId: uuid(501),
        performedAt: '2026-10-05T05:31:00+00:00',
        loadKg: null,
        reps: 12,
      },
    ],
  };
  assert.equal(exerciseRecordsWireSchema.safeParse(record).success, true);
  assert.equal(
    exerciseRecordsWireSchema.safeParse({ ...record, e1rmFormula: 'epley.v2' }).success,
    true,
  );
  assert.equal(
    exerciseRecordsWireSchema.safeParse({ ...record, e1rmFormula: 'epley.v3' }).success,
    false,
  );
  assert.equal(
    exerciseRecordsWireSchema.safeParse({ ...record, maxLoad: { ...record.maxLoad, loadKg: 80 } })
      .success,
    false,
  );
  const summary = {
    from: '2026-10-01',
    to: '2026-10-31',
    sessions: 0,
    workingSets: 0,
    volumeKgReps: null,
    exercises: [],
    muscles: [],
    adherence: null,
  };
  assert.equal(trainingSummaryWireSchema.safeParse(summary).success, true);
  assert.equal(
    trainingSummaryWireSchema.safeParse({ ...summary, volumeKgReps: '0.50' }).success,
    false,
    'not canonical',
  );
  assert.equal(
    trainingSummaryWireSchema.safeParse({
      ...summary,
      adherence: { completed: 0, due: 0, percent: '0' },
    }).success,
    false,
    'due is never 0',
  );
});

test('previousPerformance (the workout screen\'s "previous") skips the draft, discarded and deleted sessions and deleted sets, is strictly before by instant, and breaks identical starts by the greater id', () => {
  const bench = exercise(1);
  const at = (
    n: number,
    startedAt: string,
    patch: Partial<WorkoutSession> = {},
    setPatch: Partial<PerformedSet> = {},
  ) =>
    session(n, [bench], [set(n, uuid(300), { loadKg: n, ...setPatch })], { startedAt, ...patch });
  const before = '2026-10-10T11:00:00+05:30';
  const older = at(10, '2026-10-01T05:30:00Z');
  const tieLow = at(11, '2026-10-03T05:30:00Z');
  const tieHigh = at(12, '2026-10-03T05:30:00Z');
  const sessions = [
    older,
    tieLow,
    tieHigh,
    at(20, '2026-10-08T05:30:00Z', { status: 'in_progress', endedAt: null }),
    at(21, '2026-10-08T05:30:00Z', { status: 'discarded' }),
    at(22, '2026-10-08T05:30:00Z', { deletedAt: '2026-10-09T00:00:00Z' }),
    at(23, '2026-10-08T05:30:00Z', {}, { deletedAt: '2026-10-09T00:00:00Z' }),
    // The same instant as `before`, written in UTC: not strictly before.
    at(24, '2026-10-10T05:30:00Z'),
  ];
  const found = previousPerformance(sessions, bench, before);
  assert.equal(found?.session.id, tieHigh.id);
  assert.deepEqual(
    found?.sets.map((s) => s.loadKg),
    [12],
  );
  assert.equal(previousPerformance([...sessions].reverse(), bench, before)?.session.id, tieHigh.id);
  assert.equal(previousPerformance(sessions, bench, '2026-10-03T05:30:00Z')?.session.id, older.id);
  assert.equal(previousPerformance(sessions, exercise(1, { version: 2 }), before), null);
  assert.equal(previousPerformance(sessions, bench, '2026-10-01T05:30:00Z'), null);
});
test('previousOccurrence trims the muscle, and a blank one is no criterion', () => {
  const bench = exercise(1);
  const s = session(30, [bench], [set(30, uuid(300))]);
  const before = '2026-10-06T00:00:00Z';
  assert.equal(previousOccurrence([s], { before, muscle: '  chest ' })?.id, s.id);
  assert.throws(
    () => previousOccurrence([s], { before, muscle: '   ' }),
    /Choose a plan day, exercise or muscle/,
  );
});
test('a correction takes ISO 8601 instants only, as the server does', () => {
  const done = session(40, [exercise(1)], [set(40, uuid(300))]);
  const now = '2026-10-10T12:00:00Z';
  for (const startedAt of ['yesterday', '-infinity', 'Oct 5 2026 05:30', ''])
    assert.equal(
      timeCorrectionProblem(done, { startedAt, endedAt: '2026-10-05T06:30:00Z' }, now),
      'Invalid corrected time',
      startedAt,
    );
  assert.equal(
    timeCorrectionProblem(
      done,
      {
        startedAt: '2026-10-05T05:30:00Z',
        endedAt: '2026-10-05T06:30:00Z',
        pauses: [{ startedAt: 'now', endedAt: '2026-10-05T05:40:00Z' }],
      },
      now,
    ),
    'Invalid corrected time',
  );
});
