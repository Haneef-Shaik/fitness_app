import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MICRONUTRIENT_DISPLAY_UNIT,
  MICRONUTRIENT_KEYS,
  inUnit,
  micronutrientsSchema,
  scaleMicronutrients,
  totalMicronutrients,
} from './micronutrients.ts';
import { foodDraftSchema } from './food.ts';
import { foodSchema, mealItemSchema } from './models.ts';

test('a value keeps the unit its source states, and nothing is filled in', () => {
  const parsed = micronutrientsSchema.parse({ iron: { amount: 0.004, unit: 'g' } });
  assert.deepEqual(parsed, { iron: { amount: 0.004, unit: 'g' } });
  for (const key of MICRONUTRIENT_KEYS.filter((k) => k !== 'iron'))
    assert.equal(parsed[key], undefined, key);
});

test('a value without a unit, in an unknown unit, negative, null or under an unknown name is refused', () => {
  for (const bad of [
    { iron: { amount: 4 } },
    { iron: { amount: 4, unit: 'IU' } },
    { iron: { amount: -1, unit: 'mg' } },
    { iron: { amount: Number.NaN, unit: 'mg' } },
    { iron: null },
    { sugar: { amount: 1, unit: 'g' } },
    { iron: { amount: 1, unit: 'mg', per: '100g' } },
  ])
    assert.equal(micronutrientsSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

test('scaling a portion keeps units, keeps a stated zero and leaves the unknown out', () => {
  const scaled = scaleMicronutrients(
    { iron: { amount: 0.004, unit: 'g' }, vitaminC: { amount: 0, unit: 'mg' } },
    1.5,
  );
  assert.deepEqual(scaled, {
    iron: { amount: 0.006, unit: 'g' },
    vitaminC: { amount: 0, unit: 'mg' },
  });
  assert.equal('calcium' in scaled, false);
});

test('totals convert between mass units and count the items that do not state a value', () => {
  const totals = totalMicronutrients([
    { iron: { amount: 0.004, unit: 'g' }, sodium: { amount: 200, unit: 'mg' } },
    { iron: { amount: 1, unit: 'mg' }, vitaminB12: { amount: 0, unit: 'ug' } },
    undefined,
  ]);
  assert.ok(Math.abs(totals.iron!.grams - 0.005) < 1e-12);
  assert.deepEqual([totals.iron!.knownCount, totals.iron!.unknownCount], [2, 1]);
  assert.deepEqual([totals.sodium!.grams, totals.sodium!.unknownCount], [0.2, 2]);
  // Stated as zero is known; stated by no item is absent altogether, never a zero total.
  assert.deepEqual([totals.vitaminB12!.grams, totals.vitaminB12!.knownCount], [0, 1]);
  assert.equal('calcium' in totals, false);
  assert.deepEqual(totalMicronutrients([]), {});
  assert.deepEqual(totalMicronutrients([{}, undefined]), {});
});

test('an amount is shown in the unit nutrition labels use, without rounding a trace to zero', () => {
  assert.equal(MICRONUTRIENT_DISPLAY_UNIT.iron, 'mg');
  assert.equal(MICRONUTRIENT_DISPLAY_UNIT.vitaminD, 'ug');
  assert.equal(inUnit({ amount: 0.0000067, unit: 'g' }, 'ug'), 6.7);
  assert.equal(inUnit({ amount: 1.5, unit: 'g' }, 'mg'), 1500);
  assert.equal(inUnit({ amount: 250, unit: 'ug' }, 'mg'), 0.25);
  assert.ok(inUnit({ amount: 1e-12, unit: 'g' }, 'mg') > 0);
});

test('a food, a meal item and a food draft carry micronutrients, and may carry none', () => {
  const nutrients = { kcal: 1, protein: null, carbs: null, fat: null, fibre: null };
  const iron = { iron: { amount: 1, unit: 'mg' as const } };
  const food = {
    id: '00000000-0000-4000-8000-000000000001',
    version: 1,
    name: 'x',
    aliases: [],
    brand: '',
    referenceQuantity: 100,
    referenceUnit: 'g',
    nutrients,
    servings: [],
    source: '',
    sourceVersion: 'member:v1',
    ownerId: null,
    archived: false,
  };
  assert.deepEqual(foodSchema.parse({ ...food, micronutrients: iron }).micronutrients, iron);
  assert.equal(foodSchema.parse(food).micronutrients, undefined);
  const { version: _v, sourceVersion: _s, ownerId: _o, archived: _a, ...draft } = food;
  assert.equal(foodDraftSchema.safeParse({ ...draft, micronutrients: iron }).success, true);
  assert.equal(foodDraftSchema.safeParse(draft).success, true);
  assert.ok('micronutrients' in mealItemSchema.shape);
});
