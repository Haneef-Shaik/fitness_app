import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  copiedItemId,
  energyMismatch,
  FOOD_OPERATION_KINDS,
  foodAmountSchema,
  foodDraftSchema,
  foodOutcomeSchema,
  foodPayloadSchemas,
  foodSearchSchema,
  hasAnyNutrient,
  hasEnergyOrMacro,
  macroEnergy,
  mealCopyPayloadSchema,
  mealDraftSchema,
  operationSchema,
  recipeDraftSchema,
  recipeTotals,
  scaleNutrients,
  scalePortion,
  targetDraftSchema,
  targetSavePayloadSchema,
  type Food,
} from './index.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const dal: Food = {
  id: uuid(1),
  version: 1,
  name: 'Dal',
  aliases: ['daal'],
  brand: '',
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients: { kcal: 120, protein: 6, carbs: 20, fat: null, fibre: null },
  servings: [
    { name: 'katori', quantity: 150, unit: 'g' },
    { name: 'glass', quantity: 200, unit: 'ml' },
  ],
  source: 'Fixture',
  sourceVersion: '1',
  ownerId: null,
  archived: false,
};
const milk: Food = {
  ...dal,
  id: uuid(2),
  name: 'Milk',
  referenceUnit: 'ml',
  nutrients: { kcal: 60, protein: 3, carbs: 5, fat: 3, fibre: 0 },
  servings: [{ name: 'glass', quantity: 200, unit: 'ml' }],
};
const roti: Food = {
  ...dal,
  id: uuid(3),
  name: 'Roti',
  referenceQuantity: 1,
  referenceUnit: 'serving',
  nutrients: { kcal: 100, protein: 3, carbs: 18, fat: 2, fibre: 2 },
  servings: [],
};

test('a direct quantity scales known values and keeps unknown ones unknown', () => {
  const result = scalePortion(dal, { kind: 'reference', quantity: 150, unit: 'g' });
  assert.deepEqual(result.nutrients, { kcal: 180, protein: 9, carbs: 30, fat: null, fibre: null });
  assert.equal(result.ratio, 1.5);
  assert.equal(result.portion, null);
});

test('a household portion converts through the food own entry and is snapshotted', () => {
  const result = scalePortion(dal, { kind: 'portion', name: 'katori', count: 2 });
  assert.equal(result.quantity, 300);
  assert.equal(result.unit, 'g');
  assert.deepEqual(result.nutrients, { kcal: 360, protein: 18, carbs: 60, fat: null, fibre: null });
  assert.deepEqual(result.portion, { name: 'katori', count: 2, quantity: 150, unit: 'g' });
});

test('no unknown density turns millilitres into grams, in either direction', () => {
  assert.throws(
    () => scalePortion(dal, { kind: 'reference', quantity: 100, unit: 'ml' }),
    /food-specific portion/,
  );
  assert.throws(
    () => scalePortion(dal, { kind: 'portion', name: 'glass', count: 1 }),
    /food-specific portion/,
  );
  assert.throws(
    () => scalePortion(milk, { kind: 'reference', quantity: 100, unit: 'g' }),
    /food-specific portion/,
  );
  assert.equal(scalePortion(milk, { kind: 'portion', name: 'glass', count: 1 }).quantity, 200);
});

test('an unknown portion, a zero or negative amount and an oversized amount are refused', () => {
  assert.throws(
    () => scalePortion(dal, { kind: 'portion', name: 'bowl', count: 1 }),
    /no such portion/,
  );
  for (const quantity of [0, -1, Number.NaN, Infinity])
    assert.throws(() => scalePortion(dal, { kind: 'reference', quantity, unit: 'g' }));
  assert.throws(
    () => scalePortion(dal, { kind: 'reference', quantity: 100_001, unit: 'g' }),
    /Invalid portion/,
  );
  assert.equal(scalePortion(dal, { kind: 'reference', quantity: 100_000, unit: 'g' }).ratio, 1000);
  assert.throws(
    () => scalePortion(roti, { kind: 'reference', quantity: 1001, unit: 'serving' }),
    /Invalid portion|Too big/,
  );
  assert.equal(
    scalePortion(roti, { kind: 'reference', quantity: 1000, unit: 'serving' }).ratio,
    1000,
  );
  assert.throws(() =>
    scalePortion(
      { ...dal, servings: [{ name: 'big', quantity: 60_000, unit: 'g' }] },
      {
        kind: 'portion',
        name: 'big',
        count: 2,
      },
    ),
  );
});

test('scaling never invents a zero and refuses a bad ratio', () => {
  assert.deepEqual(
    scaleNutrients({ kcal: null, protein: 0, carbs: null, fat: 1, fibre: null }, 2),
    {
      kcal: null,
      protein: 0,
      carbs: null,
      fat: 2,
      fibre: null,
    },
  );
  assert.throws(() => scaleNutrients(dal.nutrients, -1));
  assert.throws(() => scaleNutrients(dal.nutrients, Number.NaN));
});

test('a custom food needs kcal or a macro, and a quick add needs any value', () => {
  assert.equal(
    hasEnergyOrMacro({ kcal: null, protein: null, carbs: null, fat: null, fibre: 4 }),
    false,
  );
  assert.equal(
    hasEnergyOrMacro({ kcal: null, protein: null, carbs: null, fat: 0, fibre: null }),
    true,
  );
  assert.equal(
    hasEnergyOrMacro({ kcal: 10, protein: null, carbs: null, fat: null, fibre: null }),
    true,
  );
  assert.equal(
    hasAnyNutrient({ kcal: null, protein: null, carbs: null, fat: null, fibre: 4 }),
    true,
  );
  assert.equal(
    hasAnyNutrient({ kcal: null, protein: null, carbs: null, fat: null, fibre: null }),
    false,
  );
});

test('macro energy mismatch warns and never alters the stated kcal', () => {
  const stated = { kcal: 500, protein: 10, carbs: 10, fat: 10, fibre: null };
  assert.equal(macroEnergy(stated), 170);
  assert.equal(energyMismatch(stated), true);
  assert.equal(stated.kcal, 500);
  assert.equal(energyMismatch({ kcal: 170, protein: 10, carbs: 10, fat: 10, fibre: null }), false);
  // a small absolute gap on a small food is not a mismatch, whatever its fraction
  assert.equal(energyMismatch({ kcal: 30, protein: 1, carbs: 1, fat: 1, fibre: null }), false);
  // an unknown component makes the check unavailable, not failed
  assert.equal(macroEnergy({ ...stated, fat: null }), null);
  assert.equal(energyMismatch({ ...stated, fat: null }), false);
  assert.equal(energyMismatch({ ...stated, kcal: null }), false);
  // exactly at the tolerance is still accepted
  assert.equal(energyMismatch({ kcal: 200, protein: 10, carbs: 10, fat: 10, fibre: null }), false);
});

test('a recipe per serving is the ingredients over the yield, and a missing value stays missing', () => {
  const full = recipeTotals(
    [
      { nutrients: { kcal: 200, protein: 10, carbs: 30, fat: 4, fibre: 2 } },
      { nutrients: { kcal: 100, protein: 2, carbs: 20, fat: 1, fibre: 1 } },
    ],
    3,
  );
  assert.deepEqual(full.total, { kcal: 300, protein: 12, carbs: 50, fat: 5, fibre: 3 });
  assert.deepEqual(full.perServing, { kcal: 100, protein: 4, carbs: 50 / 3, fat: 5 / 3, fibre: 1 });
  assert.equal(full.incomplete, false);
  const partial = recipeTotals(
    [
      { nutrients: { kcal: 200, protein: 10, carbs: null, fat: 4, fibre: null } },
      { nutrients: { kcal: 100, protein: 2, carbs: 20, fat: 1, fibre: null } },
    ],
    2,
  );
  assert.deepEqual(partial.perServing, {
    kcal: 150,
    protein: 6,
    carbs: null,
    fat: 2.5,
    fibre: null,
  });
  assert.equal(partial.incomplete, true);
  assert.throws(() => recipeTotals([], 1), /Invalid recipe/);
  assert.throws(() => recipeTotals([{ nutrients: dal.nutrients }], 0), /Invalid recipe/);
  assert.throws(() => recipeTotals([{ nutrients: dal.nutrients }], 1001), /Invalid recipe/);
});

test('a retried copy yields the same ids and a different operation yields different ones', () => {
  const md5 = (text: string) => createHash('md5').update(text).digest('hex');
  const first = copiedItemId(md5, uuid(10), uuid(20));
  assert.equal(copiedItemId(md5, uuid(10), uuid(20)), first);
  assert.notEqual(copiedItemId(md5, uuid(11), uuid(20)), first);
  assert.notEqual(copiedItemId(md5, uuid(10), uuid(21)), first);
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(mealDraftSchema.safeParse({ ...quickMeal(), id: first }).success, true);
});

function quickMeal() {
  return {
    id: uuid(30),
    source: 'quick' as const,
    label: 'Samosa',
    nutrients: { kcal: 250, protein: null, carbs: null, fat: null, fibre: null },
    category: 'snack',
    consumedAt: '2026-11-02T12:00:00+05:30',
    localDate: '2026-11-02',
    timezone: 'Asia/Kolkata',
  };
}

test('every food operation kind is a real operation kind with a strict payload', () => {
  const kinds = new Set(operationSchema.shape.kind.options);
  for (const kind of FOOD_OPERATION_KINDS) assert.equal(kinds.has(kind), true, kind);
  assert.equal(FOOD_OPERATION_KINDS.length, Object.keys(foodPayloadSchemas).length);
  assert.equal(FOOD_OPERATION_KINDS.includes('meal.copy'), true);
  assert.equal(foodPayloadSchemas['meal.delete'].safeParse({ extra: 1 }).success, false);
  assert.equal(foodPayloadSchemas['meal.delete'].safeParse({}).success, true);
});

test('schemas refuse what the server refuses', () => {
  const food = {
    id: uuid(1),
    name: 'Dal',
    aliases: [],
    brand: '',
    referenceQuantity: 100,
    referenceUnit: 'g',
    nutrients: dal.nutrients,
    servings: [{ name: 'katori', quantity: 150, unit: 'g' }],
    source: 'Home',
  };
  assert.equal(foodDraftSchema.safeParse(food).success, true);
  assert.equal(foodDraftSchema.safeParse({ ...food, referenceQuantity: 0 }).success, false);
  assert.equal(foodDraftSchema.safeParse({ ...food, referenceUnit: 'cup' }).success, false);
  assert.equal(
    foodDraftSchema.safeParse({ ...food, ownerId: uuid(9) }).success,
    false,
    'the client never names the owner',
  );
  assert.equal(
    foodAmountSchema.safeParse({ kind: 'portion', name: 'katori', count: 0 }).success,
    false,
  );
  assert.equal(
    foodAmountSchema.safeParse({ kind: 'reference', quantity: 5, unit: 'cup' }).success,
    false,
  );
  assert.equal(mealDraftSchema.safeParse(quickMeal()).success, true);
  assert.equal(mealDraftSchema.safeParse({ ...quickMeal(), label: '' }).success, false);
  assert.equal(
    mealDraftSchema.safeParse({ ...quickMeal(), localDate: '2026-02-30' }).success,
    false,
  );
  const recipe = {
    id: uuid(4),
    name: 'Khichdi',
    yieldServings: 4,
    cookedYield: { quantity: 800, unit: 'g' },
    ingredients: [
      {
        id: uuid(5),
        foodId: uuid(1),
        foodVersion: null,
        amount: { kind: 'reference', quantity: 200, unit: 'g' },
      },
    ],
    notes: '',
  };
  assert.equal(recipeDraftSchema.safeParse(recipe).success, true);
  assert.equal(recipeDraftSchema.safeParse({ ...recipe, ingredients: [] }).success, false);
  assert.equal(recipeDraftSchema.safeParse({ ...recipe, yieldServings: 0 }).success, false);
  assert.equal(
    recipeDraftSchema.safeParse({ ...recipe, cookedYield: { quantity: 1, unit: 'serving' } })
      .success,
    false,
  );
  const target = {
    id: uuid(6),
    effectiveDate: '2026-11-02',
    kcal: 2000,
    protein: 100,
    carbs: null,
    fat: null,
    fibre: null,
    method: 'manual',
  };
  assert.equal(targetDraftSchema.safeParse(target).success, true);
  assert.equal(targetDraftSchema.safeParse({ ...target, kcal: 0 }).success, false);
  assert.equal(targetDraftSchema.safeParse({ ...target, protein: -1 }).success, false);
  assert.equal(
    targetSavePayloadSchema.safeParse({ target, replace: false, confirmBackdate: false }).success,
    true,
  );
  assert.equal(targetSavePayloadSchema.safeParse({ target }).success, false);
  assert.equal(
    mealCopyPayloadSchema.safeParse({
      sourceDate: '2026-11-02',
      sourceCategory: null,
      destinationDate: '2026-11-03',
      destinationCategory: 'lunch',
      timezone: 'Asia/Kolkata',
    }).success,
    true,
  );
  assert.deepEqual(foodSearchSchema.parse({}), {
    kind: 'all',
    scope: 'all',
    archived: 'exclude',
    limit: 50,
  });
  assert.equal(foodSearchSchema.safeParse({ limit: 201 }).success, false);
  assert.equal(
    foodOutcomeSchema.safeParse({ id: uuid(1), revision: 1, warnings: ['energy_mismatch'] })
      .success,
    true,
  );
  assert.equal(
    foodOutcomeSchema.safeParse({ id: uuid(1), revision: 1, warnings: ['nope'] }).success,
    false,
  );
});

test('the shared fixture file exists with its expectations', () => {
  const fixture = JSON.parse(
    readFileSync(new URL('../fixtures/food-diary.v1.json', import.meta.url), 'utf8'),
  ) as { items: unknown[] };
  assert.ok(fixture.items.length >= 5);
});

// AP-1: a custom food nobody has logged can be deleted; a logged one is archived instead.
test('AP-1 food.delete is a food command with an empty payload', () => {
  assert.equal(FOOD_OPERATION_KINDS.includes('food.delete'), true);
  assert.equal(foodPayloadSchemas['food.delete'].safeParse({}).success, true);
  assert.equal(foodPayloadSchemas['food.delete'].safeParse({ archived: true }).success, false);
});
