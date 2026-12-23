import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ImportedMeal, ImportedSet, ImportedWorkout } from './imports.ts';
import {
  buildFoodImport,
  buildWorkoutImport,
  defaultChoices,
  historyImportSchema,
  importBatches,
  importNames,
  matchExercise,
  selectImport,
} from './importPlan.ts';
import { exerciseSchema, type Exercise } from './models.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const exercise = (n: number, name: string, over: Partial<Exercise> = {}): Exercise =>
  exerciseSchema.parse({
    id: id(n),
    version: 1,
    name,
    type: 'resistance',
    loadBasis: 'total',
    multiplier: 1,
    equipment: 'barbell',
    primaryMuscles: ['chest'],
    secondaryMuscles: [],
    instructions: '',
    aliases: [],
    ownerId: null,
    archived: false,
    ...over,
  });
const bench = exercise(1, 'Barbell bench press', { aliases: ['Flat bench'] });
const catalogue = [bench, exercise(2, 'Plank', { type: 'timed', loadBasis: 'none' })];

const set = (over: Partial<ImportedSet> = {}): ImportedSet => ({
  row: 2,
  reps: 8,
  loadKg: 60,
  durationSeconds: null,
  distanceMetres: null,
  rpe: null,
  type: 'working',
  notes: '',
  ...over,
});
const workout = (over: Partial<ImportedWorkout> = {}): ImportedWorkout => ({
  key: '2026-11-02',
  name: '',
  date: '2026-11-02',
  time: '18:04:11',
  durationSeconds: 3600,
  notes: '',
  exercises: [
    { name: 'Bench Press (Barbell)', category: 'Chest', sets: [set(), set({ row: 3 })] },
    { name: 'Cable Thing', category: '', sets: [set({ row: 4 })] },
  ],
  ...over,
});

test('a name matches exactly, by alias, or with its equipment moved to the front; nothing looser', () => {
  assert.equal(matchExercise('barbell bench PRESS', catalogue)?.id, bench.id);
  assert.equal(matchExercise('Flat Bench', catalogue)?.id, bench.id);
  assert.equal(matchExercise('Bench Press (Barbell)', catalogue)?.id, bench.id);
  assert.equal(matchExercise('Bench Press', catalogue), null);
  assert.equal(matchExercise('Incline Bench Press (Barbell)', catalogue), null);
});

test('an archived exercise is not matched', () => {
  assert.equal(matchExercise('Old one', [exercise(3, 'Old one', { archived: true })]), null);
});

test('unmatched names are offered as new exercises of the type their sets show', () => {
  const names = importNames([
    workout(),
    workout({
      exercises: [
        {
          name: 'Skipping',
          category: '',
          sets: [set({ reps: null, loadKg: null, durationSeconds: 60 })],
        },
        {
          name: 'Sled',
          category: '',
          sets: [set({ reps: null, loadKg: null, durationSeconds: 60, distanceMetres: 50 })],
        },
        { name: 'Dips', category: '', sets: [set({ loadKg: 0 })] },
      ],
    }),
  ]);
  const choices = defaultChoices(names, catalogue);
  assert.deepEqual(choices['Bench Press (Barbell)'], { kind: 'existing', exerciseId: bench.id });
  assert.deepEqual(choices['Cable Thing'], { kind: 'create', type: 'resistance' });
  assert.deepEqual(choices.Skipping, { kind: 'create', type: 'timed' });
  assert.deepEqual(choices.Sled, { kind: 'create', type: 'distance' });
  assert.deepEqual(choices.Dips, { kind: 'create', type: 'bodyweight' });
});

test('the request places wall times in the chosen zone and names new exercises with their load basis', () => {
  const workouts = [workout()];
  const out = buildWorkoutImport('strong', workouts, catalogue, {
    choices: defaultChoices(importNames(workouts), catalogue),
    zone: 'Asia/Kolkata',
    fallbackName: 'Imported workout',
  });
  assert.ok(historyImportSchema.safeParse(out.payload).success);
  const [sent] = out.payload.workouts;
  assert.equal(sent!.name, 'Imported workout');
  assert.equal(sent!.startedAt, '2026-11-02T12:34:11.000Z');
  assert.equal(sent!.endedAt, '2026-11-02T13:34:11.000Z');
  assert.equal(sent!.replaceRevision, null);
  assert.deepEqual(
    out.payload.exercises.map((e) => [
      e.ref,
      e.exerciseId,
      e.create?.loadBasis,
      e.create?.primaryMuscles,
    ]),
    [
      ['Bench Press (Barbell)', bench.id, undefined, undefined],
      ['Cable Thing', null, 'total', ['other']],
    ],
  );
  assert.equal(out.errors.length, 0);
});

test('a set that does not fit its exercise is named by row, and a skipped exercise is left out', () => {
  const workouts = [
    workout({
      exercises: [...workout().exercises, { name: 'Plank', category: '', sets: [set({ row: 9 })] }],
    }),
  ];
  const out = buildWorkoutImport('strong', workouts, catalogue, {
    choices: {
      ...defaultChoices(importNames(workouts), catalogue),
      'Cable Thing': { kind: 'skip' },
    },
    zone: 'Asia/Kolkata',
    fallbackName: 'x',
  });
  assert.deepEqual(out.errors, [{ row: 9, code: 'doesNotFit' }]);
  assert.deepEqual(
    out.payload.workouts[0]!.exercises.map((e) => e.ref),
    ['Bench Press (Barbell)'],
  );
  assert.deepEqual(
    out.payload.exercises.map((e) => e.ref),
    ['Bench Press (Barbell)'],
  );
});

test('a resistance set with no load is read as unloaded, not refused', () => {
  const workouts = [
    workout({ exercises: [{ name: 'Flat bench', category: '', sets: [set({ loadKg: null })] }] }),
  ];
  const out = buildWorkoutImport('strong', workouts, catalogue, {
    choices: defaultChoices(importNames(workouts), catalogue),
    zone: 'UTC',
    fallbackName: 'x',
  });
  assert.equal(out.payload.workouts[0]!.exercises[0]!.sets[0]!.loadKg, 0);
});

test('a wall time the zone skipped is reported, and one it repeated takes one instant', () => {
  // Europe/London: 29 March 2026 01:30 does not exist; 25 October 2026 01:30 happens twice.
  const build = (date: string) => {
    const workouts = [workout({ date, time: '01:30:00', key: date })];
    return buildWorkoutImport('strong', workouts, catalogue, {
      choices: defaultChoices(importNames(workouts), catalogue),
      zone: 'Europe/London',
      fallbackName: 'x',
    });
  };
  const gap = build('2026-03-29');
  assert.equal(gap.payload.workouts.length, 0);
  assert.deepEqual(
    gap.errors.map((e) => e.code),
    ['timeDoesNotExist'],
  );
  const twice = build('2026-10-25').payload.workouts[0]!.startedAt;
  assert.ok(['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z'].includes(twice), twice);
});

const meal = (over: Partial<ImportedMeal> = {}): ImportedMeal => ({
  key: 'k1',
  row: 2,
  label: 'Idli',
  category: 'Breakfast',
  quantity: 3,
  unit: 'piece',
  date: '2026-11-02',
  time: '08:30:00',
  instant: null,
  timezone: 'Asia/Kolkata',
  nutrients: { kcal: 210, protein: null, carbs: null, fat: null, fibre: null },
  ...over,
});

test('meals keep their own zone, and an instant with an offset is taken as written', () => {
  const out = buildFoodImport([meal(), meal({ key: 'k2', instant: '2026-11-02T01:00:00.000Z' })]);
  assert.ok(historyImportSchema.safeParse(out.payload).success);
  assert.deepEqual(
    out.payload.meals.map((m) => m.consumedAt),
    ['2026-11-02T03:00:00.000Z', '2026-11-02T01:00:00.000Z'],
  );
  assert.equal(out.payload.meals[0]!.nutrients.protein, null);
});

test('only chosen items are sent, and a changed one carries the revision the member saw', () => {
  const { payload } = buildFoodImport([meal(), meal({ key: 'k2' }), meal({ key: 'k3' })]);
  const preview = {
    items: [
      { key: 'k1', state: 'new' as const, revision: null, current: null },
      { key: 'k2', state: 'changed' as const, revision: 4, current: null },
      { key: 'k3', state: 'same' as const, revision: 1, current: null },
    ],
    created: 0,
    replaced: 0,
    skipped: 0,
    exercisesCreated: 0,
  };
  const out = selectImport(payload, preview, new Set(['k1', 'k2', 'k3']));
  assert.deepEqual(
    out.meals.map((m) => [m.key, m.replaceRevision]),
    [
      ['k1', null],
      ['k2', 4],
    ],
  );
  assert.equal(selectImport(payload, preview, new Set(['k1'])).meals.length, 1);
});

test('a workout or a meal dated ahead of now is named by row, not sent: the server would refuse the whole file', () => {
  const now = Date.parse('2026-11-02T00:00:00Z');
  const names = importNames([workout()]);
  const built = buildWorkoutImport('strong', [workout()], catalogue, {
    choices: defaultChoices(names, catalogue),
    zone: 'UTC',
    fallbackName: 'Workout',
    now,
  });
  assert.deepEqual(built.payload.workouts, []);
  assert.deepEqual(built.errors, [{ row: 2, code: 'futureDate' }]);

  const meal: ImportedMeal = {
    key: 'k',
    row: 7,
    label: 'Idli',
    category: 'Breakfast',
    quantity: 3,
    unit: 'piece',
    date: '2026-11-04',
    time: '08:00:00',
    instant: null,
    timezone: 'UTC',
    nutrients: { kcal: 200, protein: null, carbs: null, fat: null, fibre: null },
  };
  const food = buildFoodImport([meal], now);
  assert.deepEqual(food.payload.meals, []);
  assert.deepEqual(food.errors, [{ row: 7, code: 'futureDate' }]);
  assert.equal(buildFoodImport([meal], Date.parse('2026-11-05T00:00:00Z')).payload.meals.length, 1);
});

test('today’s FitNotes day, stamped noon, is sent at the present rather than refused as the future', () => {
  const now = Date.parse('2026-11-02T03:30:00Z');
  const today = workout({ date: '2026-11-02', time: '12:00:00', durationSeconds: null });
  const options = {
    choices: defaultChoices(importNames([today]), catalogue),
    zone: 'Asia/Kolkata',
    fallbackName: 'Workout',
    now,
  };
  const built = buildWorkoutImport('fitnotes', [today], catalogue, options);
  assert.deepEqual(built.errors, []);
  assert.equal(built.payload.workouts[0]!.startedAt, '2026-11-02T03:29:00.000Z');
  assert.equal(built.payload.workouts[0]!.endedAt, '2026-11-02T03:29:00.000Z');
  // Another format states its own time, so a time ahead of now stays named.
  assert.equal(
    buildWorkoutImport('strong', [today], catalogue, options).errors[0]!.code,
    'futureDate',
  );
  const tomorrow = workout({ date: '2026-11-03', time: '12:00:00' });
  assert.equal(
    buildWorkoutImport('fitnotes', [tomorrow], catalogue, options).errors[0]!.code,
    'futureDate',
  );
});

test('a large selection is saved in requests the server can finish, each with only the exercises it uses', () => {
  const one = (n: number, sets: number, ref: string) => ({
    key: `w${n}`,
    name: 'W',
    startedAt: '2026-11-02T10:00:00.000Z',
    endedAt: '2026-11-02T10:00:00.000Z',
    timezone: 'UTC',
    notes: '',
    replaceRevision: null,
    exercises: [
      {
        ref,
        sets: Array.from({ length: sets }, () => ({
          reps: 5,
          loadKg: 10,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          type: 'working' as const,
          notes: '',
        })),
      },
    ],
  });
  const meal = (n: number) => ({
    key: `m${n}`,
    label: 'Idli',
    category: 'Breakfast',
    quantity: 1,
    unit: 'piece',
    consumedAt: '2026-11-02T03:00:00.000Z',
    timezone: 'UTC',
    nutrients: { kcal: 1, protein: null, carbs: null, fat: null, fibre: null },
    replaceRevision: null,
  });
  const ex = (ref: string) => ({ ref, exerciseId: id(1), create: null });
  const batches = importBatches({
    source: 'strong',
    exercises: [ex('A'), ex('B')],
    workouts: [one(1, 300, 'A'), one(2, 300, 'B'), one(3, 100, 'B'), one(4, 700, 'A')],
    meals: [],
  });
  assert.deepEqual(
    batches.map((b) => [b.workouts.map((w) => w.key), b.exercises.map((e) => e.ref)]),
    [
      [['w1'], ['A']],
      [['w2', 'w3'], ['B']],
      [['w4'], ['A']],
    ],
  );
  const food = importBatches({
    source: 'food_csv',
    exercises: [],
    workouts: [],
    meals: Array.from({ length: 801 }, (_, i) => meal(i)),
  });
  assert.deepEqual(
    food.map((b) => b.meals.length),
    [400, 400, 1],
  );
  assert.deepEqual(importBatches({ source: 'hevy', exercises: [], workouts: [], meals: [] }), []);
});
