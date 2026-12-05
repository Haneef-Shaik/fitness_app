import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  estimateTarget,
  mifflinStJeor,
  summariseDiary,
  targetInEffect,
  targetStatesAnything,
  type DiaryItem,
  type DiaryTarget,
} from './index.ts';

interface FixtureItem {
  localDate: string;
  label: string;
  deleted?: boolean;
  nutrients: DiaryItem['nutrients'];
}
interface Fixture {
  from: string;
  to: string;
  targets: DiaryTarget[];
  items: FixtureItem[];
  expected: {
    range: Record<string, unknown>;
    days: Record<string, Record<string, unknown>>;
  };
}
const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/food-diary.v1.json', import.meta.url), 'utf8'),
) as Fixture;
const asItems = (items: FixtureItem[]): DiaryItem[] =>
  items.map((i) => ({
    localDate: i.localDate,
    nutrients: i.nutrients,
    confirmed: true,
    deletedAt: i.deleted ? '2026-11-06T00:00:00Z' : null,
  }));
const near = (actual: unknown, expected: unknown, path: string) => {
  if (typeof expected === 'number' && typeof actual === 'number')
    assert.ok(Math.abs(actual - expected) < 1e-9, `${path}: ${actual} vs ${expected}`);
  else assert.equal(actual, expected, path);
};
/** Every key `expected` names is checked; extra keys in `actual` are not (the fixture names the ones that matter). */
function contains(actual: unknown, expected: unknown, path: string) {
  if (expected !== null && typeof expected === 'object') {
    assert.equal(typeof actual, 'object', path);
    for (const [key, value] of Object.entries(expected))
      contains((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
  } else near(actual, expected, path);
}

test('AC18 fixture: unknown is not zero, unlogged days are not fasting, remaining may be negative', () => {
  const summary = summariseDiary(asItems(fixture.items), fixture.targets, fixture.from, fixture.to);
  contains(summary.range, fixture.expected.range, 'range');
  for (const [date, expected] of Object.entries(fixture.expected.days)) {
    const day = summary.days.find((d) => d.date === date);
    assert.ok(day, date);
    contains(day, expected, date);
  }
  assert.equal(summary.days.length, 7, 'one row per calendar day, logged or not');
});

test('a day of only unknown protein has no protein total, not a zero', () => {
  const day = summariseDiary(
    asItems([fixture.items[2]!]),
    fixture.targets,
    '2026-11-03',
    '2026-11-03',
  ).days[0]!;
  assert.equal(day.nutrients.protein.known, null);
  assert.equal(day.nutrients.protein.remaining, null);
  assert.equal(day.nutrients.protein.incomplete, true);
});

test('an incomplete value shows its known subtotal and no ring, a complete one over target shows one past 1', () => {
  const items = asItems([
    {
      localDate: '2026-11-02',
      label: 'a',
      nutrients: { kcal: 1000, protein: 50, carbs: null, fat: null, fibre: null },
    },
    {
      localDate: '2026-11-02',
      label: 'b',
      nutrients: { kcal: 1500, protein: null, carbs: null, fat: null, fibre: null },
    },
  ]);
  const day = summariseDiary(items, fixture.targets, '2026-11-02', '2026-11-02').days[0]!;
  assert.equal(day.nutrients.protein.known, 50);
  assert.equal(day.nutrients.protein.incomplete, true);
  assert.equal(day.nutrients.protein.progress, null, 'no falsely precise ring');
  assert.equal(day.nutrients.protein.remaining, 50, 'the remaining is against the known subtotal');
  assert.equal(day.nutrients.kcal.remaining, -500);
  assert.equal(day.nutrients.kcal.progress, 1.25);
});

test('only confirmed, non-deleted items count, and nothing outside the range does', () => {
  const items: DiaryItem[] = [
    {
      localDate: '2026-11-02',
      nutrients: { kcal: 100, protein: null, carbs: null, fat: null, fibre: null },
      confirmed: true,
      deletedAt: null,
    },
    {
      localDate: '2026-11-02',
      nutrients: { kcal: 900, protein: null, carbs: null, fat: null, fibre: null },
      confirmed: false,
      deletedAt: null,
    },
    {
      localDate: '2026-11-02',
      nutrients: { kcal: 900, protein: null, carbs: null, fat: null, fibre: null },
      confirmed: true,
      deletedAt: '2026-11-03T00:00:00Z',
    },
    {
      localDate: '2026-11-09',
      nutrients: { kcal: 900, protein: null, carbs: null, fat: null, fibre: null },
      confirmed: true,
      deletedAt: null,
    },
  ];
  const summary = summariseDiary(items, [], '2026-11-02', '2026-11-03');
  assert.equal(summary.range.nutrients.kcal.known, 100);
  assert.equal(summary.days[0]!.nutrients.kcal.target, null, 'no target means no remaining');
  assert.equal(summary.days[0]!.nutrients.kcal.remaining, null);
});

test('an empty range of days reports nothing logged, nothing known and no percent', () => {
  const summary = summariseDiary([], fixture.targets, '2026-11-02', '2026-11-03');
  assert.equal(summary.range.loggedDays, 0);
  assert.equal(summary.range.nutrients.kcal.known, null);
  assert.equal(summary.range.nutrients.kcal.average, null);
  assert.equal(summary.range.nutrients.kcal.coverage, null);
  assert.equal(summary.range.adherence.kcal.percent, null);
});

test('a bad range is refused', () => {
  assert.throws(() => summariseDiary([], [], '2026-11-03', '2026-11-02'), /Invalid date range/);
  assert.throws(() => summariseDiary([], [], '2025-01-01', '2026-11-02'), /Invalid date range/);
  assert.doesNotThrow(() => summariseDiary([], [], '2026-01-01', '2027-02-04'));
});

test('the target in force is the latest on or before the day', () => {
  assert.equal(targetInEffect(fixture.targets, '2026-10-31'), null);
  assert.equal(targetInEffect(fixture.targets, '2026-11-03')?.kcal, 2000);
  assert.equal(targetInEffect(fixture.targets, '2026-11-04')?.kcal, 1800);
  assert.equal(targetInEffect([...fixture.targets].reverse(), '2026-12-01')?.kcal, 1800);
});

test('Mifflin-St Jeor, activity factor, goal adjustment and the 25/25/50 split', () => {
  assert.equal(mifflinStJeor({ constant: 5, weightKg: 80, heightCm: 180, ageYears: 30 }), 1780);
  const loss = estimateTarget({
    constant: 5,
    weightKg: 80,
    heightCm: 180,
    ageYears: 30,
    activity: 'moderate',
    goal: 'loss',
    adjustment: null,
  });
  assert.ok(loss);
  assert.equal(loss.tdee, 1780 * 1.55);
  assert.equal(loss.adjustment, -0.1);
  assert.deepEqual([loss.kcal, loss.protein, loss.carbs, loss.fat], [2483, 155, 310, 69]);
  const woman = estimateTarget({
    constant: -161,
    weightKg: 70,
    heightCm: 165,
    ageYears: 28,
    activity: 'sedentary',
    goal: 'maintenance',
    adjustment: null,
  });
  assert.equal(woman?.kcal, 1716);
  const custom = estimateTarget({
    constant: 5,
    weightKg: 80,
    heightCm: 180,
    ageYears: 30,
    activity: 'veryActive',
    goal: 'gain',
    adjustment: 0.15,
  });
  assert.equal(custom?.adjustment, 0.15);
});

test('missing or invalid inputs send the member to manual entry, never to a guess', () => {
  assert.equal(estimateTarget({ constant: 5, weightKg: 80 }), null);
  assert.equal(
    estimateTarget({
      constant: 0,
      weightKg: 80,
      heightCm: 180,
      ageYears: 30,
      activity: 'light',
      goal: 'loss',
      adjustment: null,
    }),
    null,
    'the constant is chosen, never inferred',
  );
  assert.equal(
    estimateTarget({
      constant: 5,
      weightKg: 80,
      heightCm: 180,
      ageYears: 17,
      activity: 'light',
      goal: 'loss',
      adjustment: null,
    }),
    null,
  );
  assert.equal(
    estimateTarget({
      constant: -161,
      weightKg: 1,
      heightCm: 1,
      ageYears: 120,
      activity: 'sedentary',
      goal: 'loss',
      adjustment: null,
    }),
    null,
    'a non-positive result is refused',
  );
  assert.equal(
    targetStatesAnything({ kcal: null, protein: null, carbs: null, fat: null, fibre: null }),
    false,
  );
  assert.equal(
    targetStatesAnything({ kcal: null, protein: 0, carbs: null, fat: null, fibre: null }),
    true,
  );
});
