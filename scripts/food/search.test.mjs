import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCatalogue } from './search.mjs';

const item = (source, sourceRecordId, name, aliases = [], brand = '') => ({ source, sourceRecordId, id: `${source}:${sourceRecordId}`, name, brand, aliases });
const items = [
  item('usda-fdc', '1', 'Dal', ['daal', 'दाल', 'dhal']),
  item('usda-fdc', '2', 'Lentils, raw', ['dal, raw', 'दाल']),
  item('open-food-facts', '8901', 'Dalia', [], 'Acme'),
  item('open-food-facts', '8902', 'Medal biscuit', [], 'Gold'),
  item('usda-fdc', '3', 'Chicken breast, rotisserie'),
  item('usda-fdc', '4', 'Bread, chappatti or roti', ['chapati', 'रोटी']),
];
const names = (q) => searchCatalogue(items, q).map((r) => r.name);

test('an exact name or alias ranks first, then a prefix, then any other match', () => {
  assert.deepEqual(names('dal'), ['Dal', 'Dalia', 'Lentils, raw', 'Medal biscuit']);
  assert.equal(names('daal')[0], 'Dal');
});

test('Hindi and Hinglish queries find the record through its alias', () => {
  assert.ok(names('दाल').includes('Dal'));
  assert.deepEqual(names('chapati'), ['Bread, chappatti or roti']);
  assert.deepEqual(names('रोटी'), ['Bread, chappatti or roti']);
});

test('every word must match; a word may match the brand; matching is case-insensitive', () => {
  assert.deepEqual(names('GOLD biscuit'), ['Medal biscuit']);
  assert.deepEqual(names('chicken dal'), []);
});

test('a wildcard in the query is literal, a blank query finds nothing, and the limit applies', () => {
  assert.deepEqual(names('%'), []);
  assert.deepEqual(names('  '), []);
  assert.equal(searchCatalogue(items, 'a', 2).length, 2);
});

test('roti is a substring match, so a rotisserie dish is found too, but the exact roti record ranks first', () => {
  assert.equal(names('roti')[0], 'Bread, chappatti or roti');
});
