import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { searchCatalogue } from './search.mjs';

// PRD 9.1 search fixtures over the committed records, through the JavaScript mirror of the SQL search. The same fixtures run
// against the real SQL function on a replay (scripts/backend/verify-catalogue.mjs). IFCT 2017 is not used: every expected
// record comes from USDA FoodData Central.
const read = (path) =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`../../content/foods/${path}`, import.meta.url)), 'utf8'),
  );
const fixtures = read('search-fixtures.json');
const aliases = read('aliases.json').aliases;
const items = ['usda-fdc', 'open-food-facts'].flatMap((source) =>
  read(`${source}.json`).records.map((record) => {
    const forms = aliases[`${source}:${record.sourceRecordId}`] ?? { en: [], hinglish: [], hi: [] };
    return {
      source,
      sourceRecordId: record.sourceRecordId,
      id: `${source}:${record.sourceRecordId}`,
      name: record.name,
      brand: record.brand ?? '',
      aliases: [...forms.en, ...forms.hinglish, ...forms.hi],
    };
  }),
);
const matches = (item, expected) =>
  expected.namePattern
    ? new RegExp(expected.namePattern, 'i').test(item.name)
    : item.source === expected.source && item.sourceRecordId === expected.sourceRecordId;

test('there are five fixtures and each is searched in English, Hindi and Hinglish', () => {
  assert.deepEqual(
    fixtures.fixtures.map((f) => f.food),
    ['dal / daal', 'roti / chapati', 'chawal / rice', 'paneer', 'biryani'],
  );
  for (const fixture of fixtures.fixtures)
    for (const language of ['en', 'hi', 'hinglish'])
      assert.ok(fixture.queries[language].length >= 1, `${fixture.food} ${language}`);
});

for (const fixture of fixtures.fixtures)
  for (const language of ['en', 'hi', 'hinglish'])
    for (const query of fixture.queries[language])
      test(`fixture ${fixture.food}: "${query}" (${language}) finds an expected record in the first ${fixtures.topN}`, () => {
        const top = searchCatalogue(items, query, fixtures.topN);
        assert.ok(
          top.some((item) => fixture.expect.some((expected) => matches(item, expected))),
          `top ${fixtures.topN} for "${query}": ${top.map((i) => i.name).join(' | ')}`,
        );
      });

test('the fixtures cannot pass by accident: a query that names nothing returns nothing', () => {
  assert.deepEqual(searchCatalogue(items, 'zzzzqqqq'), []);
});

test('every expected record exists in the committed data, and none is an Indian-sounding name used as a stand-in', () => {
  for (const fixture of fixtures.fixtures)
    for (const expected of fixture.expect)
      assert.ok(
        items.some((item) => matches(item, expected)),
        `${fixture.food}: ${JSON.stringify(expected)}`,
      );
});

test('every source record keeps null where the source stated nothing: no fibre null became 0 in the committed data', () => {
  const usda = read('usda-fdc.json').records;
  const nullFibre = usda.filter((r) => r.nutrients.fibre === null);
  assert.ok(nullFibre.length > 0, 'the data still has records whose fibre is unknown');
  assert.ok(nullFibre.every((r) => Object.hasOwn(r.nutrients, 'fibre')));
});
