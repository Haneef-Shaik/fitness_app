import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foodId, runs, seedRows, seedSql } from './seed-sql.mjs';

const usda = {
  source: 'usda-fdc',
  retrievedOn: '2026-11-30',
  datasets: [{ dataset: 'sr_legacy_food', version: '2018-04', sha256: 'a'.repeat(64), url: 'u' }],
  records: [
    {
      sourceRecordId: '172420',
      dataset: 'sr_legacy_food',
      sourceVersion: '2018-04',
      name: 'Lentils, raw',
      category: 'Legumes',
      referenceQuantity: 100,
      referenceUnit: 'g',
      nutrients: { kcal: 352, protein: 24.63, carbs: 63.35, fat: 1.06, fibre: null },
      portions: [{ name: '1 cup', quantity: 192, unit: 'g' }],
      selectionRule: 'pulses',
      reviewSampled: true,
    },
  ],
};
const off = {
  source: 'open-food-facts',
  dump: { version: '2026-12-12', retrievedOn: '2026-12-12', sha256: 'b'.repeat(64) },
  records: [
    {
      sourceRecordId: '8906115983097',
      sourceVersion: '2026-12-12',
      sourceUrl: 'https://world.openfoodfacts.org/product/8906115983097',
      lastModified: '2025-03-01',
      name: "Moong dal 'special'",
      brand: 'Himalayan Natives',
      packQuantity: '1 kg',
      referenceQuantity: 100,
      referenceUnit: 'g',
      nutrients: { kcal: 345, protein: 24, carbs: 61, fat: 2.23, fibre: 19 },
      portions: [],
      reviewSampled: false,
    },
  ],
};
const aliases = {
  aliases: {
    'usda-fdc:172420': { en: ['dal, raw'], hinglish: ['dal, raw'], hi: ['दाल, raw'] },
    'open-food-facts:8906115983097': { en: [], hinglish: ['moong dal'], hi: [] },
  },
};
const rows = () => seedRows({ usda, off, aliases });

test('ids come from the source and the source record id', () => {
  assert.equal(foodId('usda-fdc', '172420'), rows().usda[0].id);
  assert.notEqual(foodId('usda-fdc', '1'), foodId('open-food-facts', '1'));
});

test('every record carries its own source, licence-bearing version, url, retrieval date and checksum', () => {
  const [u] = rows().usda;
  assert.deepEqual(
    [u.source_version, u.source_url, u.retrieved_on, u.source_checksum],
    [
      '2018-04',
      'https://fdc.nal.usda.gov/food-details/172420/nutrients',
      '2026-11-30',
      'a'.repeat(64),
    ],
  );
  const [o] = rows().off;
  assert.deepEqual(
    [o.source_version, o.source_url, o.retrieved_on, o.source_checksum],
    [
      '2026-12-12',
      'https://world.openfoodfacts.org/product/8906115983097',
      '2026-12-12',
      'b'.repeat(64),
    ],
  );
});

test('a null nutrient stays a JSON null in the seed; nothing becomes 0', () => {
  assert.equal(rows().usda[0].nutrients.fibre, null);
  assert.match(seedSql({ usda, off, aliases }), /"fibre":null/);
  assert.doesNotMatch(seedSql({ usda, off, aliases }), /"fibre":0/);
});

test('aliases map to their own record and Hinglish is stored as hi-Latn', () => {
  const { aliasRows } = rows();
  assert.equal(aliasRows.filter((a) => a.language === 'hi-Latn').length, 2);
  assert.ok(aliasRows.every((a) => (a.usda_id === null) !== (a.off_id === null)));
});

test('the SQL is one transaction, idempotent, quotes safely and cannot be escaped by a record', () => {
  const sql = seedSql({ usda, off, aliases });
  assert.match(sql, /^-- G14\.data seed/);
  assert.match(sql, /begin;[\s\S]*commit;\s*$/);
  assert.equal((sql.match(/on conflict (?:\(id\) )?do nothing/g) ?? []).length, 3);
  assert.ok(sql.includes("Moong dal 'special'"));
  const hostile = structuredClone(off);
  hostile.records[0].name = 'x $g14$; drop table public.foods; --';
  assert.throws(() => seedSql({ usda, off: hostile, aliases }), /dollar-quote/);
});

test('the seed touches only the three catalogue tables', () => {
  const targets = [...seedSql({ usda, off, aliases }).matchAll(/insert into (public\.\w+)/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(targets.sort(), [
    'public.food_catalogue_aliases',
    'public.food_source_off',
    'public.food_source_usda',
  ]);
});

test('null stays null and a stated zero stays zero in every nutrient position; an empty source seeds nothing', () => {
  const zero = {
    ...usda.records[0],
    nutrients: { kcal: 0, protein: null, carbs: 0, fat: null, fibre: 0 },
  };
  const out = seedRows({
    usda: { ...usda, records: [zero] },
    off: { ...off, records: [] },
    aliases: { aliases: {} },
  });
  assert.deepEqual(out.usda[0].nutrients, {
    kcal: 0,
    protein: null,
    carbs: 0,
    fat: null,
    fibre: 0,
  });
  assert.deepEqual([out.off.length, out.aliasRows.length], [0, 0]);
  assert.match(
    seedSql({
      usda: { ...usda, records: [zero] },
      off: { ...off, records: [] },
      aliases: { aliases: {} },
    }),
    /"protein":null/,
  );
});

test('a missing USDA retrieval date stops the seed rather than inventing one', () => {
  const { retrievedOn, ...bare } = usda;
  assert.throws(() => seedRows({ usda: bare, off, aliases }), /retrieval date/);
});

test('rows split into runs by size without losing one; a row larger than the limit goes alone', () => {
  const list = [{ a: 'x'.repeat(10) }, { a: 'y'.repeat(10) }, { a: 'z'.repeat(100) }, { a: '' }];
  assert.deepEqual(runs(list, Infinity), [list]);
  assert.deepEqual(runs([], 10), [[]]);
  const split = runs(list, 40);
  assert.deepEqual(split.flat(), list);
  assert.deepEqual(
    split.map((run) => run.length),
    [2, 1, 1],
  );
});
