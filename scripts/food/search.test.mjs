import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCatalogue } from './search.mjs';

const item = (source, sourceRecordId, name, aliases = [], brand = '') => ({
  source,
  sourceRecordId,
  id: `${source}:${sourceRecordId}`,
  name,
  brand,
  aliases,
});
const items = [
  item('usda-fdc', '1', 'Dal', ['daal', 'दाल', 'dhal']),
  item('usda-fdc', '2', 'Lentils, raw', ['dal, raw', 'दाल, raw']),
  item('open-food-facts', '8901', 'Dalia', [], 'Acme'),
  item('open-food-facts', '8902', 'Medal biscuit', [], 'Gold'),
  item('usda-fdc', '3', 'Chicken breast, rotisserie'),
  item('usda-fdc', '4', 'Bread, chappatti or roti', ['chapati', 'रोटी']),
];
const names = (q) => searchCatalogue(items, q).map((r) => r.name);

test('an exact name or alias ranks first, then a prefix, then any other match', () => {
  assert.deepEqual(names('dal'), ['Dal', 'Lentils, raw', 'Dalia', 'Medal biscuit']);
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

test('at the same rank a generic food (no brand) comes before a branded product, then the shorter name', () => {
  const list = [
    item('open-food-facts', '1', 'Parboiled rice', [], 'Acme'),
    item('usda-fdc', '2', 'White rice, cooked'),
    item('usda-fdc', '3', 'Brown rice'),
  ];
  assert.deepEqual(
    searchCatalogue(list, 'rice').map((r) => r.name),
    ['Brown rice', 'White rice, cooked', 'Parboiled rice'],
  );
});

test('a headword (the first comma part) counts as an exact match, so plain rice outranks a rice dish', () => {
  const list = [
    item('usda-fdc', '1', 'Rice pilaf'),
    item('usda-fdc', '2', 'Rice, white, cooked, no added fat'),
  ];
  assert.deepEqual(
    searchCatalogue(list, 'rice').map((r) => r.name),
    ['Rice, white, cooked, no added fat', 'Rice pilaf'],
  );
});

test('at the same rank a generic food comes before a branded one, then the shorter name, then the name, then the id', () => {
  const tie = [
    item('usda-fdc', 'b', 'Zeta bar'),
    item('usda-fdc', 'a', 'Zeta bar'),
    item('usda-fdc', 'c', 'Alpha zeta bar'),
    item('usda-fdc', 'd', 'Mu zeta'),
    item('open-food-facts', '1', 'Z', [], 'Zeta'),
  ];
  assert.deepEqual(
    searchCatalogue(tie, 'zeta').map((r) => r.id),
    ['usda-fdc:a', 'usda-fdc:b', 'usda-fdc:d', 'usda-fdc:c', 'open-food-facts:1'],
  );
  const sameLength = [item('usda-fdc', '2', 'Bb zeta'), item('usda-fdc', '1', 'Aa zeta')];
  assert.deepEqual(
    searchCatalogue(sameLength, 'zeta').map((r) => r.name),
    ['Aa zeta', 'Bb zeta'],
  );
});

test('a prefix match outranks a substring match even when the substring match has the shorter name', () => {
  const list = [item('usda-fdc', '1', 'Xyz'), item('usda-fdc', '2', 'Yxyzabc')];
  assert.deepEqual(
    searchCatalogue(list, 'xy').map((r) => r.id),
    ['usda-fdc:1', 'usda-fdc:2'],
  );
  const reversed = [item('usda-fdc', '1', 'Qxyz'), item('usda-fdc', '2', 'Xyzabcdef')];
  assert.equal(searchCatalogue(reversed, 'xy')[0].id, 'usda-fdc:2');
});

test('blank means space, tab, CR and LF only: a no-break space is part of the word, as in the SQL', () => {
  assert.equal(searchCatalogue(items, ' \t dal \r\n')[0].name, 'Dal');
  assert.deepEqual(searchCatalogue(items, ' '), []);
});
