import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationSchema, planDaySchema } from './models.ts';
import {
  completedLate,
  dayDraftSchema,
  effectiveStatus,
  exerciseDraftSchema,
  exerciseSearchSchema,
  isArchivedDay,
  LATE_WINDOW_DAYS,
  mayCount,
  occurrenceOptionSchema,
  occurrenceViewSchema,
  offerFor,
  PLAN_OPERATION_KINDS,
  planOperationKindSchema,
  planOutcomeSchema,
  planPayloadSchemas,
  prescriptionDraftSchema,
  programmeUpdatePayloadSchema,
  startIsNotInFuture,
  statusAfterRelease,
  weekdaysSchema,
  type OccurrenceState,
} from './plans.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const exercise = {
  id: uuid(1),
  name: 'Press',
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Barbell',
  primaryMuscles: ['Chest'],
  secondaryMuscles: [],
  instructions: 'Press.',
  aliases: [],
};
const prescription = {
  id: uuid(2),
  exerciseId: uuid(1),
  exerciseVersion: 1,
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
};
const day = { id: uuid(3), name: 'Chest', notes: '', weekdays: [1, 4] };

test('every plan command kind is an outbox operation kind with a payload schema', () => {
  assert.equal(PLAN_OPERATION_KINDS.length, 16);
  for (const kind of PLAN_OPERATION_KINDS) {
    assert.equal(planOperationKindSchema.safeParse(kind).success, true, kind);
    const op = {
      id: uuid(9),
      ownerId: uuid(8),
      entityId: uuid(7),
      kind,
      baseRevision: 0,
      payload: {},
      createdAt: '2026-12-05T00:00:00Z',
      dependencies: [],
      attempts: 0,
      status: 'pending',
      error: null,
    };
    assert.equal(operationSchema.safeParse(op).success, true, kind);
  }
  assert.equal(planOperationKindSchema.safeParse('programme.explode').success, false);
});

test('exercise drafts need a name, a primary muscle and a known basis, and are strict', () => {
  assert.equal(exerciseDraftSchema.safeParse(exercise).success, true);
  for (const patch of [
    { name: '  ' },
    { primaryMuscles: [] },
    { multiplier: 3 },
    { type: 'swim' },
    { loadBasis: 'x' },
    { owner: 'x' },
  ])
    assert.equal(
      exerciseDraftSchema.safeParse({ ...exercise, ...patch }).success,
      false,
      JSON.stringify(patch),
    );
});

test('prescriptions keep the PRD ranges and the rep order', () => {
  assert.equal(prescriptionDraftSchema.safeParse(prescription).success, true);
  assert.equal(
    prescriptionDraftSchema.safeParse({
      ...prescription,
      sets: 50,
      repsMin: 1,
      repsMax: 1000,
      restSeconds: 3600,
      loadKg: 2000,
    }).success,
    true,
  );
  for (const patch of [
    { sets: 0 },
    { sets: 51 },
    { repsMin: 12, repsMax: 8 },
    { repsMax: 1001 },
    { restSeconds: 3601 },
    { loadKg: -1 },
    { loadKg: 2001 },
    { distanceMetres: 0 },
    { exercise: {} },
  ])
    assert.equal(
      prescriptionDraftSchema.safeParse({ ...prescription, ...patch }).success,
      false,
      JSON.stringify(patch),
    );
});

test('weekdays are distinct whole numbers 0 to 6', () => {
  assert.equal(weekdaysSchema.safeParse([]).success, true);
  assert.equal(weekdaysSchema.safeParse([0, 6]).success, true);
  for (const bad of [[7], [-1], [1, 1], [1.5], [0, 1, 2, 3, 4, 5, 6, 0]])
    assert.equal(weekdaysSchema.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(dayDraftSchema.safeParse(day).success, true);
  assert.equal(dayDraftSchema.safeParse({ ...day, name: '' }).success, false);
});

test('each payload schema accepts its command and rejects an unknown field', () => {
  const samples: Record<string, unknown> = {
    'exercise.save': { exercise },
    'exercise.archive': { archived: true },
    'exercise.delete': {},
    'programme.delete': {},
    'day.archive': { dayId: day.id },
    'day.restore': { dayId: day.id },
    'programme.create': { programme: { id: uuid(4), name: 'P', description: '' } },
    'programme.update': { current: true },
    'programme.archive': {},
    'programme.restore': {},
    'day.save': { day, position: 0 },
    'day.move': { dayId: day.id, position: 1 },
    'day.remove': { dayId: day.id },
    'prescription.save': { dayId: day.id, prescription },
    'prescription.move': { dayId: day.id, prescriptionId: prescription.id, position: 0 },
    'prescription.remove': { dayId: day.id, prescriptionId: prescription.id },
  };
  for (const kind of PLAN_OPERATION_KINDS) {
    const schema = planPayloadSchemas[kind];
    assert.equal(schema.safeParse(samples[kind]).success, true, kind);
    assert.equal(
      schema.safeParse({ ...(samples[kind] as object), extra: 1 }).success,
      false,
      `${kind} extra`,
    );
  }
  assert.equal(
    planPayloadSchemas['day.move'].safeParse({ dayId: day.id, position: -1 }).success,
    false,
  );
  assert.equal(
    programmeUpdatePayloadSchema.safeParse({}).success,
    false,
    'an update changes something',
  );
  assert.equal(programmeUpdatePayloadSchema.safeParse({ name: 'N' }).success, true);
  assert.equal(planOutcomeSchema.safeParse({ id: uuid(1), revision: 2 }).success, true);
  assert.equal(planOutcomeSchema.safeParse({ id: uuid(1), revision: 0 }).success, false);
});

test('search arguments default to hiding archived items and bound the text and limit', () => {
  assert.deepEqual(exerciseSearchSchema.parse({}), {
    archived: 'exclude',
    scope: 'all',
    limit: 50,
  });
  for (const bad of [
    { query: 'x'.repeat(101) },
    { archived: 'sometimes' },
    { limit: 0 },
    { limit: 201 },
    { q: 1 },
  ])
    assert.equal(exerciseSearchSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

const view = {
  id: uuid(1),
  programmeId: uuid(2),
  dayId: uuid(3),
  date: '2026-10-12',
  timezone: 'Asia/Kolkata',
  status: 'missed',
  sessionId: null,
  revision: 1,
  completedLate: false,
  sessionLocalDate: null,
  programmeName: 'P',
  dayName: null,
  dayRemoved: true,
};
test('schedule rows and start options parse, including a removed day with no name', () => {
  assert.equal(occurrenceViewSchema.safeParse(view).success, true);
  assert.equal(occurrenceOptionSchema.safeParse({ ...view, offer: 'missed' }).success, true);
  assert.equal(occurrenceOptionSchema.safeParse({ ...view, offer: 'later' }).success, false);
  assert.equal(occurrenceViewSchema.safeParse({ ...view, status: 'late' }).success, false);
});

const occ = (over: Partial<OccurrenceState> = {}): OccurrenceState => ({
  date: '2026-10-12',
  timezone: 'Asia/Kolkata',
  status: 'missed',
  sessionId: null,
  ...over,
});
test('effective status, release status and completed-late follow PRD 6.3', () => {
  assert.equal(effectiveStatus(occ({ status: 'pending' }), '2026-10-13'), 'missed');
  assert.equal(effectiveStatus(occ({ status: 'pending' }), '2026-10-12'), 'pending');
  assert.equal(
    effectiveStatus(occ({ status: 'pending', sessionId: 's' }), '2026-10-13'),
    'pending',
    'a held occurrence is not missed',
  );
  assert.equal(effectiveStatus(occ({ status: 'cancelled' }), '2026-10-13'), 'cancelled');
  assert.equal(statusAfterRelease(occ({ status: 'completed' }), '2026-10-12'), 'pending');
  assert.equal(statusAfterRelease(occ({ status: 'completed' }), '2026-10-13'), 'missed');
  assert.equal(statusAfterRelease(occ({ status: 'cancelled' }), '2026-10-13'), 'cancelled');
  assert.equal(completedLate(occ({ status: 'completed' }), '2026-10-13'), true);
  assert.equal(completedLate(occ({ status: 'completed' }), '2026-10-12'), false);
  assert.equal(completedLate(occ({ status: 'completed' }), null), false);
  assert.equal(completedLate(occ({ status: 'missed' }), '2026-10-13'), false);
});

test('mayCount: seven days late is allowed; the eighth day, the day before, cancelled and held are not', () => {
  assert.equal(LATE_WINDOW_DAYS, 7);
  const at = (date: string, time = '10:00') => `${date}T${time}:00+05:30`;
  assert.equal(mayCount(occ(), at('2026-10-12'), 's'), true);
  assert.equal(mayCount(occ(), at('2026-10-19', '23:59'), 's'), true, 'day 7');
  assert.equal(mayCount(occ(), at('2026-10-20', '00:00'), 's'), false, 'day 8');
  assert.equal(mayCount(occ(), at('2026-10-11', '23:59'), 's'), false, 'the day before');
  assert.equal(mayCount(occ({ status: 'cancelled' }), at('2026-10-12'), 's'), false);
  assert.equal(mayCount(occ({ sessionId: 'other' }), at('2026-10-12'), 's'), false);
  assert.equal(mayCount(occ({ sessionId: 's' }), at('2026-10-12'), 's'), true, 'the holder itself');
  assert.equal(
    mayCount(occ({ status: 'completed', sessionId: 'other' }), at('2026-10-12'), 's'),
    false,
  );
  assert.equal(
    mayCount(occ({ status: 'completed', sessionId: null }), at('2026-10-12'), 's'),
    false,
    'completed needs its own session',
  );
  assert.equal(
    mayCount(
      occ({ timezone: 'Pacific/Honolulu', date: '2026-10-06' }),
      '2026-10-14T06:00:00Z',
      's',
    ),
    true,
    'local date, not UTC',
  );
});

test('a start is refused only beyond five minutes of clock skew', () => {
  const now = '2026-10-12T10:00:00Z';
  assert.equal(startIsNotInFuture('2026-10-12T10:05:00Z', now), true);
  assert.equal(startIsNotInFuture('2026-10-12T10:05:01Z', now), false);
  assert.equal(startIsNotInFuture('2026-10-11T10:00:00Z', now), true);
});

test('offers are today and missed occurrences up to seven days overdue, newest first, never held, cancelled or future', () => {
  const at = '2026-10-14T05:00:00+05:30';
  const list = [
    occ({ date: '2026-10-06' }),
    occ({ date: '2026-10-07' }),
    occ({ date: '2026-10-12' }),
    occ({ date: '2026-10-14', status: 'pending' }),
    occ({ date: '2026-10-15', status: 'pending' }),
    occ({ date: '2026-10-13', status: 'cancelled' }),
    occ({ date: '2026-10-11', sessionId: 'x' }),
    occ({ date: '2026-10-10', status: 'completed', sessionId: 'y' }),
  ];
  const offered = offerFor(list, at);
  assert.deepEqual(
    offered.map((o) => [o.date, o.offer]),
    [
      ['2026-10-14', 'today'],
      ['2026-10-12', 'missed'],
      ['2026-10-07', 'missed'],
    ],
  );
  assert.deepEqual(offerFor([], at), []);
});

// AP-1: delete an unused programme or custom exercise, and archive or restore one plan day.
test('AP-1 delete and day archive commands take exactly their payloads', () => {
  assert.equal(planPayloadSchemas['programme.delete'].safeParse({}).success, true);
  assert.equal(planPayloadSchemas['programme.delete'].safeParse({ force: true }).success, false);
  assert.equal(planPayloadSchemas['exercise.delete'].safeParse({}).success, true);
  assert.equal(planPayloadSchemas['exercise.delete'].safeParse({ version: 1 }).success, false);
  for (const kind of ['day.archive', 'day.restore'] as const) {
    assert.equal(planPayloadSchemas[kind].safeParse({ dayId: uuid(3) }).success, true, kind);
    assert.equal(planPayloadSchemas[kind].safeParse({}).success, false, kind);
    assert.equal(planPayloadSchemas[kind].safeParse({ dayId: 'x' }).success, false, kind);
    assert.equal(planPayloadSchemas[kind].safeParse({ dayId: uuid(3), x: 1 }).success, false, kind);
  }
});

test('AP-1 a plan day may carry an archived flag, and only a boolean', () => {
  const base = { id: uuid(3), name: 'Chest', notes: '', exercises: [], weekdays: [1] };
  assert.equal(planDaySchema.safeParse(base).success, true);
  assert.equal(planDaySchema.safeParse({ ...base, archived: true }).success, true);
  assert.equal(planDaySchema.safeParse({ ...base, archived: 'yes' }).success, false);
  assert.equal(isArchivedDay(base), false);
  assert.equal(isArchivedDay({ ...base, archived: false }), false);
  assert.equal(isArchivedDay({ ...base, archived: true }), true);
});
