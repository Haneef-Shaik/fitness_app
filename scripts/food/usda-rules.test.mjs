import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectionRule } from './usda-rules.mjs';

test('survey: Indian dishes and staples are taken', () => {
  for (const name of [
    'Dal',
    'Bread, chappatti or roti',
    'Cheese, paneer',
    'Biryani with chicken',
    'Palak Paneer',
    'Idli',
    'Lentils, from dried, no added fat',
  ])
    assert.notEqual(selectionRule(name, 'survey_fndds_food'), null, name);
});

test('survey: roti must not match rotisserie, and unrelated foods are left', () => {
  assert.equal(selectionRule('Chicken breast, rotisserie, skin eaten', 'survey_fndds_food'), null);
  assert.equal(
    selectionRule('Nutrition bar (Zone Perfect Classic Crunch)', 'survey_fndds_food'),
    null,
  );
  assert.equal(selectionRule('Pizza, cheese, thin crust', 'survey_fndds_food'), null);
});

test('ingredients: raw staples are taken from SR Legacy and Foundation', () => {
  for (const name of [
    'Lentils, raw',
    'Pigeon peas (red gram), mature seeds, raw',
    'Chickpea flour (besan)',
    'Butter, Clarified butter (ghee)',
    'Okra, raw',
    'Rice, white, long-grain, regular, raw, unenriched',
  ])
    assert.notEqual(selectionRule(name, 'sr_legacy_food'), null, name);
});

test('the exclude rule wins over an include rule', () => {
  assert.equal(selectionRule('Baby food, lentil soup', 'sr_legacy_food'), null);
  assert.equal(selectionRule('Restaurant, Chinese, fried rice', 'sr_legacy_food'), null);
});

test('an excluded word keeps out a name that an include rule would otherwise take (rotisserie, frozen, soup)', () => {
  assert.notEqual(
    selectionRule('Chicken tikka masala', 'survey_fndds_food'),
    null,
    'the plain name is taken',
  );
  for (const name of [
    'Chicken tikka masala, rotisserie style',
    'Chicken tikka masala, frozen meal',
    'Chicken tikka masala soup',
  ])
    assert.equal(selectionRule(name, 'survey_fndds_food'), null, name);
});
