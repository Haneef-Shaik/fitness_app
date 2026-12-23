import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  detectImportSource,
  IMPORT_ROW_MAX,
  parseFoodImport,
  parseWorkoutImport,
  statedUnits,
  type ImportTable,
} from './imports.ts';

/** A minimal quoted-CSV splitter for the fixtures only; the app reads files with its own RFC 4180 reader. */
function table(text: string, delimiter = ','): ImportTable {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line, i) => {
      const cells: string[] = [];
      let cell = '';
      let quoted = false;
      for (let at = 0; at < line.length; at += 1) {
        const c = line[at]!;
        if (quoted && c === '"' && line[at + 1] === '"') {
          cell += '"';
          at += 1;
        } else if (c === '"') quoted = !quoted;
        else if (c === delimiter && !quoted) {
          cells.push(cell);
          cell = '';
        } else cell += c;
      }
      return { row: i + 1, cells: [...cells, cell] };
    });
}
const fixture = (name: string, delimiter?: string) =>
  table(readFileSync(new URL(`../fixtures/imports/${name}`, import.meta.url), 'utf8'), delimiter);

const KG = { weight: 'kg', distance: 'km' } as const;
const LB = { weight: 'lb', distance: 'mi' } as const;
const close = (got: number | null | undefined, want: number) =>
  assert.ok(Math.abs((got ?? NaN) - want) < 1e-6, `${got} is not ${want}`);

test('each published format is recognised by its header, and an unknown file is not', () => {
  const sources: [string, string | undefined, string][] = [
    ['fitnotes.csv', ',', 'fitnotes'],
    ['fitnotes-header-unit.csv', ',', 'fitnotes'],
    ['strong-ios.csv', ',', 'strong'],
    ['strong-semicolon.csv', ';', 'strong'],
    ['strong-android.csv', ';', 'strong'],
    ['hevy.csv', ',', 'hevy'],
    ['hevy-imperial.csv', ',', 'hevy'],
    ['food.csv', ',', 'food_csv'],
  ];
  for (const [name, delimiter, source] of sources)
    assert.equal(detectImportSource(fixture(name, delimiter)[0]!.cells), source, name);
  assert.equal(detectImportSource(['name', 'phone']), null);
});

test('units are read where the file states them and left to the member where it does not', () => {
  assert.deepEqual(statedUnits(fixture('fitnotes.csv')), {
    weight: 'kg',
    distance: 'km',
    needsDistance: false,
  });
  assert.equal(statedUnits(fixture('fitnotes-header-unit.csv')).weight, 'kg');
  assert.deepEqual(statedUnits(fixture('strong-ios.csv')), {
    weight: null,
    distance: null,
    needsDistance: false,
  });
  assert.deepEqual(statedUnits(fixture('strong-semicolon.csv', ';')), {
    weight: 'kg',
    distance: 'm',
    needsDistance: false,
  });
  assert.deepEqual(statedUnits(fixture('strong-android.csv', ';')), {
    weight: 'lb',
    distance: 'mi',
    needsDistance: false,
  });
  assert.equal(statedUnits(fixture('hevy.csv')).weight, 'kg');
  assert.equal(statedUnits(fixture('hevy-imperial.csv')).weight, 'lb');
  assert.equal(statedUnits(fixture('hevy-imperial.csv')).distance, 'mi');
});

test('FitNotes: one workout per date, at noon, with its sets, comments and a timed distance', () => {
  const out = parseWorkoutImport(fixture('fitnotes.csv'), KG);
  assert.equal(out.source, 'fitnotes');
  assert.deepEqual(
    out.workouts.map((w) => [w.key, w.date, w.time, w.durationSeconds]),
    [
      ['2026-11-02', '2026-11-02', '12:00:00', null],
      ['2026-11-04', '2026-11-04', '12:00:00', null],
    ],
  );
  const [bench, run] = out.workouts[0]!.exercises;
  assert.equal(bench!.name, 'Flat Barbell Bench Press');
  assert.equal(bench!.category, 'Chest');
  assert.equal(bench!.sets.length, 2);
  assert.equal(bench!.sets[1]!.notes, 'felt good, fast');
  assert.deepEqual(
    [run!.sets[0]!.distanceMetres, run!.sets[0]!.durationSeconds, run!.sets[0]!.loadKg],
    [5800, 1740, null],
  );
  assert.equal(out.errors.length, 0);
});

test('Strong: markers give set types, rest timers are left out, and pounds are converted', () => {
  const out = parseWorkoutImport(fixture('strong-ios.csv'), LB);
  assert.equal(out.workouts.length, 1);
  const [workout] = out.workouts;
  assert.deepEqual(
    [workout!.name, workout!.date, workout!.time, workout!.durationSeconds],
    ['Push Day', '2026-11-02', '18:04:11', 3900],
  );
  const [bench, plank] = workout!.exercises;
  assert.deepEqual(
    bench!.sets.map((s) => [s.type, s.reps, s.rpe]),
    [
      ['warmup', 10, null],
      ['working', 8, 8],
      ['drop', 12, null],
    ],
  );
  close(bench!.sets[1]!.loadKg, 62.5 * 0.45359237);
  assert.equal(plank!.sets[0]!.durationSeconds, 45);
  assert.equal(out.skipped, 1);
});

test('Strong: the semicolon export keeps kilograms whatever the member chose, and reads a failure set', () => {
  const out = parseWorkoutImport(fixture('strong-semicolon.csv', ';'), LB);
  const [workout] = out.workouts;
  assert.equal(workout!.durationSeconds, 4806);
  assert.deepEqual(
    workout!.exercises[0]!.sets.map((s) => [s.type, s.loadKg, s.reps]),
    [
      ['working', 40, 5],
      ['failure', 40, 3],
    ],
  );
});

test('Strong: the Android export takes its units from its columns', () => {
  const out = parseWorkoutImport(fixture('strong-android.csv', ';'), KG);
  const [squat, running] = out.workouts[0]!.exercises;
  close(squat!.sets[0]!.loadKg, 225 * 0.45359237);
  close(running!.sets[0]!.distanceMetres, 2 * 1609.344);
  assert.equal(running!.sets[0]!.durationSeconds, 1200);
  assert.equal(out.workouts[0]!.durationSeconds, 3120);
});

test('Hevy: both unit systems and both date forms', () => {
  const metric = parseWorkoutImport(fixture('hevy.csv'), LB);
  const [workout] = metric.workouts;
  assert.deepEqual(
    [workout!.name, workout!.date, workout!.time, workout!.durationSeconds],
    ['Weekend Long', '2026-12-05', '11:37:00', 4680],
  );
  assert.deepEqual(
    workout!.exercises[1]!.sets.map((s) => [s.type, s.loadKg, s.rpe]),
    [
      ['warmup', 20, null],
      ['drop', 25, 7.5],
      ['failure', 25, null],
    ],
  );
  assert.equal(workout!.exercises[2]!.sets[0]!.distanceMetres, 3200);
  const imperial = parseWorkoutImport(fixture('hevy-imperial.csv'), KG).workouts[0]!;
  assert.deepEqual([imperial.date, imperial.time], ['2026-10-01', '20:28:00']);
  close(imperial.exercises[0]!.sets[0]!.loadKg, 135 * 0.45359237);
});

test('workout rows that cannot be read are reported by row, never dropped silently', () => {
  const rows = table(
    [
      'Date,Exercise,Category,Weight,Weight Unit,Reps,Distance,Distance Unit,Time',
      'yesterday,Squat,Legs,50,kgs,5,,,',
      '2026-11-02,,Legs,50,kgs,5,,,',
      '2026-11-02,Squat,Legs,,,,,,',
      '2026-11-02,Squat,Legs,fifty,kgs,5,,,',
      '2026-11-02,Squat,Legs,2500,kgs,5,,,',
      '2026-11-02,Squat,Legs,50,stone,5,,,',
      '2026-11-02,Squat,Legs,50,kgs,5,,,',
    ].join('\n'),
  );
  const out = parseWorkoutImport(rows, KG);
  assert.deepEqual(
    out.errors.map((e) => [e.row, e.code]),
    [
      [2, 'badDate'],
      [3, 'noExercise'],
      [4, 'noValues'],
      [5, 'badNumber'],
      [6, 'outOfRange'],
      [7, 'badUnit'],
    ],
  );
  assert.equal(out.workouts[0]!.exercises[0]!.sets.length, 1);
});

test('food: minimum fields, missing nutrients stay empty, and unusable rows are named', () => {
  const out = parseFoodImport(fixture('food.csv'));
  assert.deepEqual(
    out.meals.map((m) => [m.label, m.category, m.quantity, m.unit, m.date, m.time, m.timezone]),
    [
      ['Idli', 'Breakfast', 3, 'piece', '2026-11-02', '08:30:00', 'Asia/Kolkata'],
      ['Sambar', 'Breakfast', 1, 'bowl', '2026-11-02', '08:30:00', 'Asia/Kolkata'],
      ['Dal', 'Lunch', 200, 'g', '2026-11-02', '13:10:00', 'Asia/Kolkata'],
    ],
  );
  assert.deepEqual(out.meals[1]!.nutrients, {
    kcal: 130,
    protein: null,
    carbs: null,
    fat: null,
    fibre: null,
  });
  assert.equal(out.meals[2]!.nutrients.carbs, null);
  assert.deepEqual(
    out.errors.map((e) => [e.row, e.code]),
    [
      [5, 'duplicateRow'],
      [6, 'badTimezone'],
      [7, 'noNutrition'],
    ],
  );
  assert.equal(new Set(out.meals.map((m) => m.key)).size, 3);
});

test('a file over the row limit is refused whole', () => {
  const header = fixture('fitnotes.csv')[0]!;
  const row = fixture('fitnotes.csv')[1]!;
  const many = [
    header,
    ...Array.from({ length: IMPORT_ROW_MAX + 1 }, (_, i) => ({ ...row, row: i + 2 })),
  ];
  assert.throws(() => parseWorkoutImport(many, KG), /tooManyRows/);
});

test('a file exported again gives the same keys, whatever its units or row order: that is how a re-import is known', () => {
  const keys = (name: string, delimiter?: string) =>
    parseWorkoutImport(fixture(name, delimiter), KG)
      .workouts.map((w) => w.key)
      .sort();
  assert.deepEqual(keys('strong-ios.csv'), ['2026-11-02T18:04:11|Push Day']);
  assert.deepEqual(keys('strong-semicolon.csv', ';'), ['2026-11-03T07:15:00|Strength 24']);
  assert.deepEqual(keys('hevy.csv'), ['2026-12-05T11:37:00|Weekend Long']);
  const [header, ...rows] = fixture('hevy.csv');
  const shuffled = parseWorkoutImport([header!, ...rows.reverse()], LB);
  assert.deepEqual(shuffled.workouts.map((w) => w.key).sort(), keys('hevy.csv'));
});

test('a distance with no unit is asked about, even beside a unit column, and the answer is used', () => {
  const file = table(
    'Date,Exercise,Category,Reps,Distance,Distance Unit,Time\n2026-11-02,Run,Cardio,,3,,0:10:00\n2026-11-02,Row,Cardio,,2,km,0:10:00',
  );
  assert.deepEqual(statedUnits(file), { weight: null, distance: 'km', needsDistance: true });
  const metres = (distance: 'm' | 'mi') =>
    parseWorkoutImport(file, { weight: 'kg', distance }).workouts[0]!.exercises.map(
      (e) => e.sets[0]!.distanceMetres,
    );
  assert.deepEqual(metres('m'), [3, 2000]);
  assert.deepEqual(metres('mi'), [4828.032, 2000]);
});

test('exactly the row limit is read', () => {
  const rows = Array.from({ length: IMPORT_ROW_MAX }, () => '2026-11-02,Curl,Arms,5');
  const out = parseWorkoutImport(table(['Date,Exercise,Category,Reps', ...rows].join('\n')), KG);
  assert.equal(out.workouts[0]!.exercises[0]!.sets.length, IMPORT_ROW_MAX);
});

test('a food row with a date and no time is named, not placed at a made-up hour', () => {
  const out = parseFoodImport(
    table(
      'consumed_at,timezone,meal_name,food_name,quantity,unit,kcal\n2026-11-02,Asia/Kolkata,Breakfast,Idli,3,piece,210',
    ),
  );
  assert.deepEqual(out.meals, []);
  assert.deepEqual(out.errors, [{ row: 2, code: 'badDate' }]);
});
