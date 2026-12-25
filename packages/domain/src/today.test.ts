import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DiaryTarget } from './diary.ts';
import type {
  BodyEntry,
  Exercise,
  Goal,
  MealItem,
  Occurrence,
  PerformedSet,
  WorkoutSession,
} from './models.ts';
import { todaySummary, type TodayInput } from './today.ts';
import { isEmptyWorkout } from './training.ts';

// AC05 (Today part): every Today figure is derived from the source records on read, so an edit or a delete of a source
// record changes Today the same way it changes the source screen.

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = uuid(999);
const TODAY = '2026-11-12'; // a Thursday; its week runs Monday 9 to Sunday 15 November

const bench: Exercise = {
  id: uuid(1),
  version: 1,
  name: 'Bench press',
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

function set(n: number, loadKg: number, reps: number, performedAt: string): PerformedSet {
  return {
    id: uuid(n),
    mutationId: uuid(n + 500),
    instanceId: uuid(100),
    reps,
    loadKg,
    durationSeconds: null,
    distanceMetres: null,
    rpe: null,
    rir: null,
    type: 'working',
    notes: '',
    performedAt,
    revision: 1,
    deletedAt: null,
  };
}

function session(
  n: number,
  localDate: string,
  status: WorkoutSession['status'],
  sets: PerformedSet[] = [],
): WorkoutSession {
  return {
    id: uuid(n),
    ownerId: OWNER,
    name: `Session ${n}`,
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    startedAt: `${localDate}T05:00:00Z`,
    endedAt: status === 'in_progress' ? null : `${localDate}T06:00:00Z`,
    timezone: 'Asia/Kolkata',
    localDate,
    status,
    revision: 1,
    instances: [{ id: uuid(100), exercise: bench, prescription: null, skipped: false }],
    sets,
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'synced',
  };
}

function meal(n: number, localDate: string, kcal: number | null, protein: number): MealItem {
  return {
    id: uuid(n),
    ownerId: OWNER,
    label: `Meal ${n}`,
    foodId: null,
    quantity: 1,
    unit: 'serving',
    nutrients: { kcal, protein, carbs: null, fat: null, fibre: null },
    category: 'lunch',
    consumedAt: `${localDate}T07:00:00Z`,
    localDate,
    timezone: 'Asia/Kolkata',
    source: '',
    confirmed: true,
    estimate: false,
    revision: 1,
    deletedAt: null,
  };
}

function body(n: number, localDate: string, weightKg: number | null, hour = '03'): BodyEntry {
  return {
    id: uuid(n),
    ownerId: OWNER,
    measuredAt: `${localDate}T${hour}:00:00Z`,
    localDate,
    timezone: 'Asia/Kolkata',
    weightKg,
    bodyFat: null,
    measurements: {},
    notes: weightKg === null ? 'rest day' : '',
    deletedAt: null,
    revision: 1,
    source: null,
    externalId: null,
    sourceApp: null,
  };
}

const goalBase: Goal = {
  id: uuid(300),
  name: 'Cut',
  type: 'loss',
  metric: 'weight',
  exerciseId: null,
  exerciseVersion: null,
  loadBasis: null,
  fixedLoadKg: null,
  baseline: 80,
  baselineSetId: null,
  baselineCutoff: '2026-11-01T00:00:00Z',
  startDate: '2026-11-01',
  deadline: null,
  target: 75,
  rangeMin: null,
  rangeMax: null,
  status: 'active',
  notes: '',
  revision: 1,
  deletedAt: null,
};
const strengthGoal: Goal = {
  ...goalBase,
  id: uuid(301),
  name: 'Bench 100',
  type: 'strength',
  metric: 'max_load',
  exerciseId: bench.id,
  exerciseVersion: 1,
  loadBasis: 'total',
  baseline: 80,
  target: 100,
};
const customGoal: Goal = {
  ...goalBase,
  id: uuid(302),
  name: 'Learn to swim',
  type: 'custom',
  metric: 'manual',
};
const occurrence: Occurrence = {
  id: uuid(400),
  programmeId: uuid(401),
  dayId: uuid(402),
  date: TODAY,
  timezone: 'Asia/Kolkata',
  status: 'pending',
  sessionId: null,
  revision: 1,
};
const target: DiaryTarget = {
  effectiveDate: '2026-11-01',
  kcal: 2000,
  protein: 150,
  carbs: null,
  fat: null,
  fibre: null,
};

/** A Today input whose meals keep their ids, so a test can edit one. */
type Records = Omit<TodayInput, 'meals'> & { meals: MealItem[] };

function input(): Records {
  return {
    date: TODAY,
    weeklyGoal: 4,
    sessions: [
      session(10, '2026-11-08', 'completed'), // the Sunday before: last week
      session(11, '2026-11-09', 'completed', [set(20, 90, 5, '2026-11-09T05:30:00Z')]),
      session(12, '2026-11-11', 'completed', [set(21, 85, 5, '2026-11-11T05:30:00Z')]),
      session(13, '2026-11-11', 'discarded'),
    ],
    occurrences: [occurrence],
    meals: [meal(30, TODAY, 600, 40), meal(31, TODAY, 400, 30), meal(32, '2026-11-11', 900, 70)],
    targets: [target],
    body: [
      body(40, '2026-11-05', 80.4), // outside the seven days that end today (6 to 12 November)
      body(41, '2026-11-07', 79.6),
      body(42, '2026-11-10', 79.0),
      body(43, TODAY, 78.4, '02'),
      body(44, TODAY, 78.0, '04'), // the later weight on the same day is the day's value
      body(45, TODAY, null, '05'), // a note only never displaces it
    ],
    goals: [
      goalBase,
      strengthGoal,
      customGoal,
      { ...goalBase, id: uuid(303), name: 'Paused', status: 'paused' },
      { ...goalBase, id: uuid(304), name: 'Deleted', deletedAt: '2026-11-05T00:00:00Z' },
    ],
  };
}

test('Today shows each card from its source records', () => {
  const today = todaySummary(input());
  assert.equal(today.date, TODAY);
  assert.deepEqual(today.workout, {
    action: 'start',
    occurrenceId: occurrence.id,
    programmeId: occurrence.programmeId,
    dayId: occurrence.dayId,
  });
  assert.equal(today.nutrition.date, TODAY);
  assert.equal(today.nutrition.itemCount, 2);
  assert.equal(today.nutrition.nutrients.kcal.known, 1000);
  assert.equal(today.nutrition.nutrients.kcal.remaining, 1000);
  assert.equal(today.nutrition.nutrients.protein.known, 70);
  assert.equal(today.nutrition.nutrients.protein.target, 150);
  assert.deepEqual(today.body.latest, {
    localDate: TODAY,
    value: 78,
    entryId: uuid(44),
    measuredAt: `${TODAY}T04:00:00Z`,
  });
  // 6 to 12 November: 7th 79.6, 10th 79.0, 12th 78.0. The 5th is outside, missing days are not filled.
  assert.equal(today.body.sevenDay?.count, 3);
  assert.equal(
    Math.round(today.body.sevenDay!.value * 1e6),
    Math.round(((79.6 + 79 + 78) / 3) * 1e6),
  );
  assert.deepEqual(
    today.goals.map((g) => [g.id, g.progress.state]),
    [
      [goalBase.id, 'progress'],
      [strengthGoal.id, 'progress'],
      [customGoal.id, 'manual'],
    ],
  );
  const loss = today.goals[0]!.progress;
  assert.ok(loss.state === 'progress');
  assert.equal(Math.round(loss.progress * 1e6), 400000); // (78 − 80) / (75 − 80)
  const strength = today.goals[1]!.progress;
  assert.ok(strength.state === 'progress');
  assert.equal(strength.current.value, 90);
  assert.equal(Math.round(strength.progress * 1e6), 500000); // (90 − 80) / (100 − 80)
  assert.deepEqual(today.week, {
    from: '2026-11-09',
    to: '2026-11-15',
    completed: 2,
    days: ['2026-11-09', '2026-11-11'],
    goal: 4,
  });
});

test('Today follows edits and deletes of its sources', () => {
  const base = input();
  const edited: Records = {
    ...base,
    sessions: base.sessions.map((s) =>
      s.id === uuid(11)
        ? { ...s, sets: s.sets.map((x) => ({ ...x, deletedAt: '2026-11-12T08:00:00Z' })) }
        : s.id === uuid(12)
          ? { ...s, deletedAt: '2026-11-12T08:00:00Z' }
          : s,
    ),
    meals: base.meals.map((m) =>
      m.id === uuid(30)
        ? { ...m, nutrients: { ...m.nutrients, kcal: null, protein: 45 } }
        : m.id === uuid(31)
          ? { ...m, deletedAt: '2026-11-12T08:00:00Z' }
          : m,
    ),
    body: base.body.map((b) =>
      b.id === uuid(44) ? { ...b, deletedAt: '2026-11-12T08:00:00Z' } : b,
    ),
    goals: base.goals.map((g) => (g.id === goalBase.id ? { ...g, target: 70 } : g)),
  };
  const today = todaySummary(edited);
  // Meal 30 now states no kcal and meal 31 is deleted: kcal is unknown, protein is the one remaining item's.
  assert.equal(today.nutrition.itemCount, 1);
  assert.equal(today.nutrition.nutrients.kcal.known, null);
  assert.equal(today.nutrition.nutrients.kcal.incomplete, true);
  assert.equal(today.nutrition.nutrients.protein.known, 45);
  // The later weight is deleted: the earlier weight that day is the value again.
  assert.equal(today.body.latest?.value, 78.4);
  assert.equal(
    Math.round(today.body.sevenDay!.value * 1e6),
    Math.round(((79.6 + 79 + 78.4) / 3) * 1e6),
  );
  const loss = today.goals[0]!.progress;
  assert.ok(loss.state === 'progress');
  assert.equal(Math.round(loss.progress * 1e6), 160000); // (78.4 − 80) / (70 − 80)
  // The 90 kg set is deleted and the 85 kg session is deleted: no set counts any more.
  assert.deepEqual(today.goals[1]!.progress, { state: 'baseline_only', outsideWindow: null });
  assert.equal(today.week.completed, 1);
  assert.deepEqual(today.week.days, ['2026-11-09']);
});

test('Today resumes an active workout before a scheduled one and otherwise offers a choice', () => {
  const base = input();
  const active = { ...session(14, TODAY, 'in_progress'), startedAt: `${TODAY}T04:00:00Z` };
  const later = { ...session(15, TODAY, 'in_progress'), startedAt: `${TODAY}T05:00:00Z` };
  assert.deepEqual(todaySummary({ ...base, sessions: [...base.sessions, active, later] }).workout, {
    action: 'resume',
    sessionId: later.id,
  });
  assert.deepEqual(
    todaySummary({
      ...base,
      sessions: [...base.sessions, { ...later, deletedAt: `${TODAY}T06:00:00Z` }],
    }).workout,
    {
      action: 'start',
      occurrenceId: occurrence.id,
      programmeId: occurrence.programmeId,
      dayId: occurrence.dayId,
    },
  );
  for (const occurrences of [
    [],
    [{ ...occurrence, status: 'completed' as const }],
    [{ ...occurrence, date: '2026-11-13' }],
    [{ ...occurrence, sessionId: uuid(16) }],
  ])
    assert.deepEqual(todaySummary({ ...base, occurrences }).workout, { action: 'choose' });
});

test('Today with no records shows nothing measured, not zeros', () => {
  const today = todaySummary({
    date: TODAY,
    weeklyGoal: null,
    sessions: [],
    occurrences: [],
    meals: [],
    targets: [],
    body: [],
    goals: [goalBase],
  });
  assert.deepEqual(today.workout, { action: 'choose' });
  assert.equal(today.nutrition.logged, false);
  assert.equal(today.nutrition.nutrients.kcal.known, null);
  assert.equal(today.nutrition.nutrients.kcal.target, null);
  assert.equal(today.body.latest, null);
  assert.equal(today.body.sevenDay, null);
  assert.deepEqual(today.goals[0]!.progress, { state: 'not_measured' });
  assert.deepEqual(today.week, {
    from: '2026-11-09',
    to: '2026-11-15',
    completed: 0,
    days: [],
    goal: null,
  });
});

test('Today refuses a malformed date and a strength goal without its exercise', () => {
  assert.throws(() => todaySummary({ ...input(), date: '12/11/2026' }), /Invalid date/);
  assert.throws(() => todaySummary({ ...input(), date: '2026-02-31' }), /Invalid date/);
  const broken = { ...strengthGoal, exerciseId: null };
  assert.deepEqual(todaySummary({ ...input(), goals: [broken] }).goals[0]!.progress, {
    state: 'baseline_needs_review',
  });
});

test('Today never offers to resume a workout that was opened and left with nothing in it', () => {
  const base = input();
  const opened = { ...session(14, TODAY, 'in_progress'), instances: [] };
  assert.equal(isEmptyWorkout(opened), true);
  assert.deepEqual(
    todaySummary({ ...base, sessions: [...base.sessions, opened], occurrences: [] }).workout,
    { action: 'choose' },
  );
  assert.equal(
    todaySummary({ ...base, sessions: [...base.sessions, opened] }).workout.action,
    'start',
  );
  // One exercise is work worth keeping, and so is the planned day a workout holds.
  assert.equal(isEmptyWorkout(session(15, TODAY, 'in_progress')), false);
  assert.equal(isEmptyWorkout({ ...opened, occurrenceId: uuid(16) }), false);
  assert.equal(isEmptyWorkout({ ...opened, status: 'completed' }), false);
});
