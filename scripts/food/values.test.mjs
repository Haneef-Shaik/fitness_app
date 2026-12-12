import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  offServing,
  offNutrients,
  usdaNutrients,
  usdaPortions,
  amountOrNull,
  round2,
} from './values.mjs';

test('amountOrNull: a blank or unreadable value is null, a stated zero stays zero', () => {
  assert.equal(amountOrNull(''), null);
  assert.equal(amountOrNull(undefined), null);
  assert.equal(amountOrNull('n/a'), null);
  assert.equal(amountOrNull('-3'), null);
  assert.equal(amountOrNull('0'), 0);
  assert.equal(amountOrNull('0.0'), 0);
  assert.equal(amountOrNull('12.5'), 12.5);
});

test('usdaNutrients: survey files key nutrients by number, the others by id, and a missing one is null', () => {
  const survey = usdaNutrients(
    { 208: '145', 203: '8.6', 204: '4.31', 205: '19.17', 291: '7.5' },
    'number',
  );
  assert.deepEqual(survey, { kcal: 145, protein: 8.6, carbs: 19.17, fat: 4.31, fibre: 7.5 });
  const byId = usdaNutrients({ 1008: '52', 1003: '0.3', 1004: '0.2', 1005: '14' }, 'id');
  assert.deepEqual(byId, { kcal: 52, protein: 0.3, carbs: 14, fat: 0.2, fibre: null });
});

test('usdaNutrients: a stated zero is kept as zero and is not confused with an absent value', () => {
  const out = usdaNutrients({ 1008: '884', 1003: '0', 1004: '99.5', 1005: '0' }, 'id');
  assert.equal(out.protein, 0);
  assert.equal(out.carbs, 0);
  assert.equal(out.fibre, null);
});

test('usdaNutrients: Foundation energy falls back to the Atwater factors only when 1008 is absent', () => {
  assert.equal(usdaNutrients({ 2047: '350', 2048: '340' }, 'id').kcal, 340);
  assert.equal(usdaNutrients({ 2047: '350' }, 'id').kcal, 350);
  assert.equal(usdaNutrients({ 1008: '300', 2047: '350' }, 'id').kcal, 300);
  assert.equal(usdaNutrients({}, 'id').kcal, null);
});

test('usdaPortions: household measures keep the source gram weight and nothing is invented', () => {
  const units = new Map([
    ['1000', 'cup'],
    ['9999', 'undetermined'],
  ]);
  const rows = [
    {
      amount: '1',
      measure_unit_id: '1000',
      portion_description: '',
      modifier: 'cooked',
      gram_weight: '158',
    },
    {
      amount: '0',
      measure_unit_id: '9999',
      portion_description: '1 large chappatti or roti (8")',
      modifier: '60990',
      gram_weight: '52',
    },
    {
      amount: '0',
      measure_unit_id: '9999',
      portion_description: 'Quantity not specified',
      modifier: '90000',
      gram_weight: '40',
    },
    {
      amount: '1',
      measure_unit_id: '9999',
      portion_description: '',
      modifier: 'slice',
      gram_weight: '30',
    },
    {
      amount: '1',
      measure_unit_id: '9999',
      portion_description: '',
      modifier: '',
      gram_weight: '30',
    },
    {
      amount: '1',
      measure_unit_id: '1000',
      portion_description: '',
      modifier: 'no weight',
      gram_weight: '',
    },
    {
      amount: '1',
      measure_unit_id: '1000',
      portion_description: '',
      modifier: 'zero weight',
      gram_weight: '0',
    },
  ];
  assert.deepEqual(usdaPortions(rows, units), [
    { name: '1 cup, cooked', quantity: 158, unit: 'g' },
    { name: '1 large chappatti or roti (8")', quantity: 52, unit: 'g' },
    { name: '1 slice', quantity: 30, unit: 'g' },
  ]);
});

test('usdaPortions: a repeated name is listed once', () => {
  const units = new Map([['1', 'cup']]);
  const row = {
    amount: '1',
    measure_unit_id: '1',
    portion_description: '',
    modifier: '',
    gram_weight: '200',
  };
  assert.equal(usdaPortions([row, { ...row, gram_weight: '210' }], units).length, 1);
});

test('offNutrients: blank fields are null, never 0 (a stated 0 is kept)', () => {
  const out = offNutrients({
    'energy-kcal_100g': '350',
    proteins_100g: '',
    carbohydrates_100g: '0',
    fat_100g: '1.5',
    fiber_100g: '',
  });
  assert.deepEqual(out, { kcal: 350, protein: null, carbs: 0, fat: 1.5, fibre: null });
});

test('offServing: a gram serving is a portion; a millilitre serving is never turned into grams', () => {
  assert.deepEqual(offServing({ serving_size: '30 g', serving_quantity: '30' }), {
    name: '30 g',
    quantity: 30,
    unit: 'g',
  });
  assert.deepEqual(offServing({ serving_size: '1 biscuit (10g)', serving_quantity: '10' }), {
    name: '1 biscuit (10g)',
    quantity: 10,
    unit: 'g',
  });
  assert.equal(offServing({ serving_size: '250 ml', serving_quantity: '250' }), null);
  assert.equal(offServing({ serving_size: '1 glass (200 ml)', serving_quantity: '200' }), null);
  assert.equal(offServing({ serving_size: '', serving_quantity: '' }), null);
  assert.equal(offServing({ serving_size: '2 pieces', serving_quantity: '' }), null);
  assert.equal(offServing({ serving_size: '0 g', serving_quantity: '0' }), null);
});

test('round2 trims floating tails, keeps null as null and a real zero as zero', () => {
  assert.equal(round2(428.57142857143), 428.57);
  assert.equal(round2(null), null);
  assert.equal(round2(0), 0);
  assert.deepEqual(
    offNutrients({
      'energy-kcal_100g': '428.57142857143',
      proteins_100g: '8.5714285714286',
      carbohydrates_100g: '',
      fat_100g: '0',
      fiber_100g: '',
    }),
    { kcal: 428.57, protein: 8.57, carbs: null, fat: 0, fibre: null },
  );
});

test('offServing: a serving in pieces, or in two units, or with a zero quantity, is not a gram portion', () => {
  assert.equal(offServing({ serving_size: '2 pieces', serving_quantity: '40' }), null);
  assert.equal(offServing({ serving_size: '100 g (3.5 fl oz)', serving_quantity: '100' }), null);
  assert.equal(offServing({ serving_size: '0 g', serving_quantity: '0' }), null);
  assert.equal(offServing({ serving_size: '30 g', serving_quantity: '' }), null);
  assert.deepEqual(offServing({ serving_size: '30 g', serving_quantity: '30' }), {
    name: '30 g',
    quantity: 30,
    unit: 'g',
  });
});

test('usdaPortions: a portion built from an amount needs a positive amount; the cap is 12 and names are at most 100 characters', () => {
  const units = new Map([['9999', 'undetermined']]);
  const row = (amount, modifier = 'slice') => ({
    gram_weight: '30',
    portion_description: '',
    measure_unit_id: '9999',
    amount,
    modifier,
  });
  assert.deepEqual(usdaPortions([row('0'), row('')], units), []);
  assert.deepEqual(usdaPortions([row('2')], units), [{ name: '2 slice', quantity: 30, unit: 'g' }]);
  const many = Array.from({ length: 20 }, (_, i) => ({
    gram_weight: '10',
    portion_description: `portion ${i}`,
  }));
  assert.equal(usdaPortions(many, units).length, 12);
  const [long] = usdaPortions([{ gram_weight: '10', portion_description: 'x'.repeat(150) }], units);
  assert.equal(long.name.length, 100);
});

test('amountOrNull: Infinity, NaN and exponent forms are not amounts', () => {
  for (const raw of ['Infinity', '-Infinity', 'NaN', '1e999', '1e3'])
    assert.equal(amountOrNull(raw), null, raw);
});
