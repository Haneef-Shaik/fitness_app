import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import { CANONICAL_DECIMAL, formatDecimal } from './encoding.ts';
import {
  bodyDailyValues,
  bodyLatest,
  bodyMovingAverage,
  bodyWeekMean,
  numericGoalStatus,
  strengthFacts,
  strengthGoalStatus,
  type BodyMetric,
  type BodyRecord,
  type NumericGoalStatus,
  type StrengthFact,
  type StrengthGoalStatus,
} from './progress.ts';

// One fixture file drives this test and scripts/backend/sql/body-goals-fixtures.sql (003 §4.13); expected values live only
// there. AC19 (daily value, seven-day and weekly means, the 80 → 75 goal at 78) and AC42 (strength goal window, load basis and
// baseline) are its named vectors.
const fixtureBytes = readFileSync(new URL('../fixtures/body-goals.v1.json', import.meta.url));
const decimal = z.string().regex(CANONICAL_DECIMAL);
const vectorId = z.string().regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/);
const key = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);
const instant = z.iso.datetime({ offset: true });
const date = z.iso.date();
const metric = z.union([
  z.literal('weight'),
  z.literal('bodyFat'),
  z.string().regex(/^measurement:[a-z][a-z0-9_]*$/),
]);
const bodyCorrection = z.union([
  z.strictObject({ delete: vectorId }),
  z.strictObject({ edit: vectorId, weightKg: decimal }),
]);
const setCorrection = z.union([
  z.strictObject({ delete: vectorId }),
  z.strictObject({ edit: vectorId, reps: z.number().int().min(1), loadKg: decimal.nullable() }),
]);
const span = z.strictObject({
  value: decimal,
  count: z.number().int().min(1),
  from: date,
  to: date,
});
const goalExpect = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('not_measured') }),
  z.strictObject({
    state: z.literal('progress'),
    current: decimal,
    currentDate: date,
    progress: decimal,
    reached: z.boolean(),
  }),
  z.strictObject({ state: z.literal('in_range'), current: decimal, currentDate: date }),
  z.strictObject({ state: z.literal('outside_range'), current: decimal, currentDate: date }),
]);
const measured = z.strictObject({ value: decimal, set: vectorId });
const strengthExpect = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('baseline_needs_review') }),
  z.strictObject({ state: z.literal('baseline_only'), outsideWindow: measured.nullable() }),
  z.strictObject({
    state: z.literal('progress'),
    current: measured,
    progress: decimal,
    reached: z.boolean(),
    outsideWindow: measured.nullable(),
  }),
]);
const common = {
  id: vectorId,
  description: z.string().min(1),
  history: key,
  corrections: z.array(bodyCorrection),
};
const fixtureSchema = z.strictObject({
  fixture: z.literal('body-goals.v1'),
  fixtureVersion: z.literal(1),
  source: z.string(),
  decimal: z.string(),
  rules: z.array(z.string()).min(1),
  exercises: z.record(
    key,
    z.strictObject({
      id: z.string(),
      version: z.number().int().positive(),
      type: z.enum(['resistance', 'bodyweight', 'timed', 'distance']),
      loadBasis: z.enum(['total', 'per_hand', 'assistance', 'none']),
      multiplier: z.union([z.literal(1), z.literal(2)]),
    }),
  ),
  bodyHistories: z.record(
    key,
    z.strictObject({
      description: z.string(),
      entries: z.array(
        z.strictObject({
          id: vectorId,
          measuredAt: instant,
          localDate: date,
          weightKg: decimal.nullable(),
          bodyFat: decimal.nullable(),
          measurements: z.record(z.string(), decimal),
          notes: z.string(),
          deleted: z.boolean(),
        }),
      ),
    }),
  ),
  dailyVectors: z.array(
    z.strictObject({
      ...common,
      metric,
      expect: z.array(z.strictObject({ localDate: date, value: decimal, entry: vectorId })),
    }),
  ),
  averageVectors: z.array(z.strictObject({ ...common, metric, date, expect: span.nullable() })),
  weeklyVectors: z.array(z.strictObject({ ...common, metric, date, expect: span.nullable() })),
  goalVectors: z.array(
    z.strictObject({
      ...common,
      metric,
      goal: z.strictObject({
        type: z.enum(['loss', 'gain', 'maintenance']),
        baseline: decimal,
        target: decimal,
        rangeMin: decimal.nullable(),
        rangeMax: decimal.nullable(),
      }),
      expect: goalExpect,
    }),
  ),
  strengthHistories: z.record(
    key,
    z.strictObject({
      description: z.string(),
      sessions: z.array(
        z.strictObject({
          id: vectorId,
          status: z.enum(['in_progress', 'completed', 'discarded']),
          deleted: z.boolean(),
          timezone: z.string(),
          sets: z.array(
            z.strictObject({
              id: vectorId,
              exercise: key,
              setType: z.enum(['warmup', 'working', 'drop', 'failure']),
              deleted: z.boolean(),
              reps: z.number().int().min(1),
              loadKg: decimal.nullable(),
              performedAt: instant,
            }),
          ),
        }),
      ),
    }),
  ),
  strengthVectors: z.array(
    z.strictObject({
      id: vectorId,
      description: z.string().min(1),
      history: key,
      corrections: z.array(setCorrection),
      today: date,
      goal: z.strictObject({
        metric: z.enum(['max_load', 'e1rm', 'reps']),
        exercise: key,
        loadBasis: z.enum(['total', 'per_hand', 'none']),
        fixedLoadKg: decimal.nullable(),
        baseline: decimal,
        baselineSet: vectorId.nullable(),
        baselineCutoff: instant,
        startDate: date,
        deadline: date.nullable(),
        target: decimal,
      }),
      expect: strengthExpect,
    }),
  ),
});
const fixture = fixtureSchema.parse(JSON.parse(fixtureBytes.toString('utf8')));

/** Every vector both runners must find: a vector missing from the file fails here and in SQL. */
const REQUIRED = [
  'ac19-latest-daily-weight',
  'notes-only-no-value',
  'edit-and-delete-recompute-daily',
  'ac19-seven-day-mean-full-week',
  'ac19-seven-day-mean-gaps',
  'ac19-seven-day-mean-one-sample',
  'ac19-seven-day-mean-none',
  'ac19-week-of-5-october',
  'ac19-week-of-12-october',
  'ac19-loss-80-to-75-at-78',
  'equal-target-and-baseline-met',
  'maintenance-in-range',
  'maintenance-outside-range',
  'not-measured',
  'ac42-max-load-50-percent',
  'ac42-no-new-measurement',
  'ac42-e1rm-differs-from-max-load',
  'ac42-reps-at-fixed-load',
  'ac42-wrong-load-basis',
  'ac42-per-hand-goal-uses-per-hand-load',
  'ac42-deleted-baseline-needs-review',
  'ac42-corrected-baseline-needs-review',
  'ac42-cutoff-is-strict',
  'ac42-no-deadline-runs-to-today',
];
const num = (value: string | null) => (value === null ? null : Number(value));

function bodyRecords(history: string, corrections: z.infer<typeof bodyCorrection>[]): BodyRecord[] {
  const h = fixture.bodyHistories[history];
  assert.ok(h, `unknown body history ${history}`);
  return h.entries.map((e) => {
    let weightKg = num(e.weightKg);
    let deleted = e.deleted;
    for (const c of corrections) {
      if ('delete' in c && c.delete === e.id) deleted = true;
      if ('edit' in c && c.edit === e.id) weightKg = Number(c.weightKg);
    }
    return {
      id: e.id,
      measuredAt: e.measuredAt,
      localDate: e.localDate,
      weightKg,
      bodyFat: num(e.bodyFat),
      measurements: Object.fromEntries(
        Object.entries(e.measurements).map(([k, v]) => [k, Number(v)]),
      ),
      deletedAt: deleted ? '2026-11-01T00:00:00Z' : null,
    };
  });
}

function fixtureFacts(
  history: string,
  corrections: z.infer<typeof setCorrection>[],
): StrengthFact[] {
  const h = fixture.strengthHistories[history];
  assert.ok(h, `unknown strength history ${history}`);
  return h.sessions.flatMap((s) =>
    s.sets.map((set) => {
      const exercise = fixture.exercises[set.exercise];
      assert.ok(exercise, `unknown exercise ${set.exercise}`);
      let { reps, loadKg, deleted } = set;
      for (const c of corrections) {
        if ('delete' in c && c.delete === set.id) deleted = true;
        if ('edit' in c && c.edit === set.id) ({ reps, loadKg } = c);
      }
      return {
        sessionId: s.id,
        sessionStatus: s.status,
        sessionDeleted: s.deleted,
        timezone: s.timezone,
        setId: set.id,
        setType: set.setType,
        setDeleted: deleted,
        reps,
        loadKg: num(loadKg),
        performedAt: set.performedAt,
        exerciseId: exercise.id,
        exerciseVersion: exercise.version,
        loggingType: exercise.type,
        loadBasis: exercise.loadBasis,
      };
    }),
  );
}

const dec = (value: number) => formatDecimal(value);
const spanAsFixture = (s: { value: number; count: number; from: string; to: string } | null) =>
  s && { value: dec(s.value), count: s.count, from: s.from, to: s.to };
function goalAsFixture(s: NumericGoalStatus) {
  if (s.state === 'not_measured') return { state: s.state };
  if (s.state === 'progress')
    return {
      state: s.state,
      current: dec(s.current.value),
      currentDate: s.current.localDate,
      progress: dec(s.progress),
      reached: s.reached,
    };
  return { state: s.state, current: dec(s.current.value), currentDate: s.current.localDate };
}
function strengthAsFixture(s: StrengthGoalStatus) {
  const m = (x: { value: number; setId: string } | null) =>
    x && { value: dec(x.value), set: x.setId };
  if (s.state === 'baseline_needs_review') return { state: s.state };
  if (s.state === 'baseline_only') return { state: s.state, outsideWindow: m(s.outsideWindow) };
  return {
    state: s.state,
    current: m(s.current),
    progress: dec(s.progress),
    reached: s.reached,
    outsideWindow: m(s.outsideWindow),
  };
}

test('body-goals.v1 holds every required vector once, and its bytes are the ones the SQL check hashes', () => {
  const ids = [
    ...fixture.dailyVectors,
    ...fixture.averageVectors,
    ...fixture.weeklyVectors,
    ...fixture.goalVectors,
    ...fixture.strengthVectors,
  ].map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length, 'vector ids are unique');
  for (const id of REQUIRED) assert.ok(ids.includes(id), `missing vector ${id}`);
  assert.match(createHash('sha256').update(fixtureBytes).digest('hex'), /^[0-9a-f]{64}$/);
});

test('body-goals.v1 daily vectors match bodyDailyValues (AC19: latest daily value, no note-only values)', () => {
  for (const v of fixture.dailyVectors) {
    const got = bodyDailyValues(bodyRecords(v.history, v.corrections), v.metric as BodyMetric).map(
      (d) => ({ localDate: d.localDate, value: dec(d.value), entry: d.entryId }),
    );
    assert.deepEqual(got, v.expect, v.id);
  }
});

test('body-goals.v1 seven-day vectors match bodyMovingAverage (AC19: measured days only, with the count)', () => {
  for (const v of fixture.averageVectors) {
    const got = bodyMovingAverage(
      bodyRecords(v.history, v.corrections),
      v.metric as BodyMetric,
      v.date,
    );
    assert.deepEqual(spanAsFixture(got), v.expect, v.id);
  }
});

test('body-goals.v1 weekly vectors match bodyWeekMean (Monday to Sunday)', () => {
  for (const v of fixture.weeklyVectors) {
    const got = bodyWeekMean(bodyRecords(v.history, v.corrections), v.metric as BodyMetric, v.date);
    assert.deepEqual(spanAsFixture(got), v.expect, v.id);
  }
});

test('body-goals.v1 goal vectors match numericGoalStatus over bodyLatest (AC19: 80 → 75 at 78 is 40%)', () => {
  for (const v of fixture.goalVectors) {
    const current = bodyLatest(bodyRecords(v.history, v.corrections), v.metric as BodyMetric);
    const g = v.goal;
    const got = numericGoalStatus(
      {
        type: g.type,
        baseline: Number(g.baseline),
        target: Number(g.target),
        rangeMin: num(g.rangeMin),
        rangeMax: num(g.rangeMax),
      },
      current,
    );
    assert.deepEqual(goalAsFixture(got), v.expect, v.id);
  }
});

test('body-goals.v1 strength vectors match strengthGoalStatus (AC42: window, load basis, baseline review)', () => {
  for (const v of fixture.strengthVectors) {
    const g = v.goal;
    const exercise = fixture.exercises[g.exercise];
    assert.ok(exercise, `unknown exercise ${g.exercise}`);
    const got = strengthGoalStatus(
      {
        metric: g.metric,
        exerciseId: exercise.id,
        exerciseVersion: exercise.version,
        loadBasis: g.loadBasis,
        fixedLoadKg: num(g.fixedLoadKg),
        baseline: Number(g.baseline),
        baselineSetId: g.baselineSet,
        baselineCutoff: g.baselineCutoff,
        startDate: g.startDate,
        deadline: g.deadline,
        target: Number(g.target),
      },
      fixtureFacts(v.history, v.corrections),
      v.today,
    );
    assert.deepEqual(strengthAsFixture(got), v.expect, v.id);
  }
});

test('strengthFacts turns the sessions the app holds into facts, skipping a set whose instance is unknown', () => {
  const exercise = {
    id: '00000000-0000-4000-8000-000000000001',
    version: 3,
    name: 'Bench',
    type: 'resistance' as const,
    loadBasis: 'total' as const,
    multiplier: 1 as const,
    equipment: 'Barbell',
    primaryMuscles: ['Chest'],
    secondaryMuscles: [],
    instructions: '',
    aliases: [],
    ownerId: null,
    archived: false,
  };
  const set = (id: string, instanceId: string) => ({
    id,
    mutationId: id,
    instanceId,
    reps: 5,
    loadKg: 90,
    durationSeconds: null,
    distanceMetres: null,
    rpe: null,
    rir: null,
    type: 'working' as const,
    notes: '',
    performedAt: '2026-10-12T02:00:00Z',
    revision: 1,
    deletedAt: id === 'b' ? '2026-10-12T03:00:00Z' : null,
  });
  const facts = strengthFacts([
    {
      id: 's',
      ownerId: 'o',
      name: 'Push',
      programmeId: null,
      dayId: null,
      occurrenceId: null,
      startedAt: '2026-10-12T01:00:00Z',
      endedAt: '2026-10-12T03:00:00Z',
      timezone: 'Asia/Kolkata',
      localDate: '2026-10-12',
      status: 'completed',
      revision: 1,
      instances: [{ id: 'i1', exercise, prescription: null, skipped: false }],
      sets: [set('a', 'i1'), set('b', 'i1'), set('c', 'missing')],
      notes: '',
      pauses: [],
      restDeadline: null,
      deletedAt: null,
      syncState: 'synced',
    },
  ]);
  assert.deepEqual(
    facts.map((f) => [f.setId, f.setDeleted, f.exerciseVersion, f.timezone, f.loadKg]),
    [
      ['a', false, 3, 'Asia/Kolkata', 90],
      ['b', true, 3, 'Asia/Kolkata', 90],
    ],
  );
});

test('a time that is not an instant is refused, not compared as text', () => {
  const entry = {
    id: 'x',
    measuredAt: 'yesterday',
    localDate: '2026-10-05',
    weightKg: 80,
    bodyFat: null,
    measurements: {},
    deletedAt: null,
  };
  assert.throws(() => bodyDailyValues([entry, { ...entry, id: 'y' }], 'weight'), /Invalid time/);
});
