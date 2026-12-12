import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFoodContent, MIN_DISTINCT, readFoodContent } from './check.mjs';
import { uuidv5 } from '../content/ids.mjs';

const nutrients = { kcal: 340, protein: 22, carbs: 57, fat: 1.5, fibre: null };
const usdaRecord = (i) => ({
  sourceRecordId: String(1000 + i),
  dataset: 'sr_legacy_food',
  sourceVersion: '2018-04',
  name: `Staple ${i}`,
  category: null,
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients: { ...nutrients },
  portions: [{ name: '1 cup', quantity: 150, unit: 'g' }],
  selectionRule: 'pulses',
  reviewSampled: false,
});
const offRecord = (i) => ({
  sourceRecordId: `890100000${String(i).padStart(4, '0')}`,
  sourceVersion: '2026-12-12',
  sourceUrl: `https://world.openfoodfacts.org/product/890100000${String(i).padStart(4, '0')}`,
  lastModified: '2025-01-01',
  name: `Snack ${i}`,
  brand: `Brand ${i}`,
  packQuantity: null,
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients: { ...nutrients },
  portions: [],
  reviewSampled: false,
});
const registry = {
  'usda-fdc': {
    kind: 'licensed-data',
    title: 'USDA FoodData Central',
    url: 'https://fdc.nal.usda.gov/',
    licence: 'CC0-1.0',
    licenceName: 'CC0 1.0 Universal',
    licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    versions: ['2018-04'],
    retrievedOn: '2026-12-12',
    table: 'food_source_usda',
    contentFile: 'foods/usda-fdc.json',
    evidence: 'docs/evidence/G14.data/licence-usda-fdc.md',
    decision: 'D9',
    creditRequired: false,
    attribution: { name: 'USDA FoodData Central', url: 'https://fdc.nal.usda.gov' },
    photos: 'not bundled',
  },
  'open-food-facts': {
    kind: 'licensed-data',
    title: 'Open Food Facts',
    url: 'https://world.openfoodfacts.org/',
    licence: 'ODbL-1.0',
    licenceName: 'Open Database License (ODbL) 1.0',
    licenceUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    contentsLicence: 'DbCL-1.0',
    versions: ['2026-12-12'],
    retrievedOn: '2026-12-12',
    table: 'food_source_off',
    contentFile: 'foods/open-food-facts.json',
    evidence: 'docs/evidence/G14.data/licence-open-food-facts.md',
    decision: 'D9',
    creditRequired: true,
    attribution: { name: 'Open Food Facts', url: 'https://openfoodfacts.org' },
    photos: 'not bundled',
  },
};
const base = () => ({
  registry: structuredClone(registry),
  files: {
    'usda-fdc': {
      schema: 'fitlog.food-source.v1',
      source: 'usda-fdc',
      datasets: [
        { dataset: 'sr_legacy_food', version: '2018-04', archive: 'x.zip', sha256: 'a'.repeat(64) },
      ],
      records: Array.from({ length: 300 }, (_, i) => usdaRecord(i)),
    },
    'open-food-facts': {
      schema: 'fitlog.food-source.v1',
      source: 'open-food-facts',
      dump: { version: '2026-12-12', sha256: 'b'.repeat(64), bytes: 1566842284 },
      records: Array.from({ length: 300 }, (_, i) => offRecord(i)),
    },
  },
  aliases: {
    schema: 'fitlog.food-aliases.v1',
    licence: 'LicenseRef-FitLog-Original',
    aliases: { 'usda-fdc:1000': { en: ['staple'], hinglish: [], hi: ['दाल'] } },
  },
  migrations:
    'create table public.food_source_usda (id uuid); create table public.food_source_off (id uuid);',
  exists: () => true,
});
const problemsOf = (mutate) => {
  const input = base();
  mutate?.(input);
  return checkFoodContent(input).problems;
};

test('a complete, licensed, reviewed set passes and reports its distinct count', () => {
  const out = checkFoodContent(base());
  assert.deepEqual(out.problems, []);
  assert.equal(out.distinct, 600);
  assert.ok(out.distinct >= MIN_DISTINCT);
});

test('fewer than 500 distinct reviewed records fails; aliases and repeats do not count', () => {
  assert.match(
    problemsOf((i) => (i.files['open-food-facts'].records.length = 150)).join('\n'),
    /only 450 distinct/,
  );
  assert.match(
    problemsOf((i) =>
      i.files['usda-fdc'].records.push({ ...usdaRecord(1), sourceRecordId: '9999' }),
    ).join('\n'),
    /same food as/,
  );
});

test('a record without a licence-bearing source version, or with an unregistered version, fails', () => {
  assert.match(
    problemsOf((i) => (i.files['usda-fdc'].records[0].sourceVersion = '1999-01')).join('\n'),
    /sourceVersion 1999-01 is not a registered version/,
  );
  assert.match(
    problemsOf((i) => delete i.files['usda-fdc'].records[0].sourceVersion).join('\n'),
    /sourceVersion/,
  );
});

test('a missing nutrient must stay null: a missing key, a string and a negative value fail', () => {
  assert.match(
    problemsOf((i) => delete i.files['usda-fdc'].records[0].nutrients.fibre).join('\n'),
    /nutrients\.fibre is missing/,
  );
  assert.match(
    problemsOf((i) => (i.files['usda-fdc'].records[0].nutrients.fibre = '')).join('\n'),
    /nutrients\.fibre/,
  );
  assert.match(
    problemsOf((i) => (i.files['usda-fdc'].records[0].nutrients.protein = -1)).join('\n'),
    /nutrients\.protein/,
  );
});

test('energy must be stated: a record with null kcal fails', () => {
  assert.match(
    problemsOf((i) => (i.files['open-food-facts'].records[0].nutrients.kcal = null)).join('\n'),
    /kcal must be stated/,
  );
});

test('portions are grams with a positive weight; a millilitre portion fails; no density field is allowed', () => {
  assert.match(
    problemsOf(
      (i) =>
        (i.files['usda-fdc'].records[0].portions = [{ name: '1 cup', quantity: 240, unit: 'ml' }]),
    ).join('\n'),
    /portion/,
  );
  assert.match(
    problemsOf((i) => (i.files['usda-fdc'].records[0].densityGPerMl = 1)).join('\n'),
    /unknown field densityGPerMl/,
  );
  assert.match(
    problemsOf((i) => (i.files['usda-fdc'].records[0].referenceUnit = 'ml')).join('\n'),
    /referenceUnit must be g/,
  );
});

test('no image, photo or contributor field is allowed in an Open Food Facts record', () => {
  assert.match(
    problemsOf((i) => (i.files['open-food-facts'].records[0].imageUrl = 'https://x/y.jpg')).join(
      '\n',
    ),
    /unknown field imageUrl/,
  );
  assert.match(
    problemsOf(
      (i) =>
        (i.files['open-food-facts'].records[0].name =
          'Photo https://images.openfoodfacts.org/x.jpg'),
    ).join('\n'),
    /name/,
  );
});

test('each licence must match its source; ODbL needs a credit, an attribution and its own table', () => {
  assert.match(
    problemsOf((i) => (i.registry['open-food-facts'].licence = 'CC0-1.0')).join('\n'),
    /open-food-facts.*licence must be ODbL-1.0/,
  );
  assert.match(
    problemsOf((i) => (i.registry['open-food-facts'].creditRequired = false)).join('\n'),
    /creditRequired must be true/,
  );
  assert.match(
    problemsOf((i) => (i.registry['usda-fdc'].licence = 'ODbL-1.0')).join('\n'),
    /usda-fdc.*licence must be CC0-1.0/,
  );
  assert.match(
    problemsOf((i) => (i.registry['open-food-facts'].table = 'food_source_usda')).join('\n'),
    /two sources share the table food_source_usda/,
  );
  assert.match(
    problemsOf((i) => (i.migrations = 'create table public.food_source_usda (id uuid);')).join(
      '\n',
    ),
    /no migration creates public.food_source_off/,
  );
});

test('the licence record must exist in docs/evidence/G14.data and the registry versions must match the data', () => {
  assert.match(
    problemsOf((i) => (i.exists = (path) => !path.includes('licence-open-food-facts'))).join('\n'),
    /evidence file .* does not exist/,
  );
  assert.match(
    problemsOf((i) => (i.registry['usda-fdc'].versions = ['2018-04', '2099-01'])).join('\n'),
    /registry lists version 2099-01 but no record uses it/,
  );
  assert.match(
    problemsOf((i) => (i.registry['usda-fdc'].evidence = 'docs/evidence/CT-1/x.md')).join('\n'),
    /evidence must be a file under docs\/evidence\/G14.data/,
  );
});

test('every alias must point at a record, use the right script, and the licence must be FitLog original', () => {
  assert.match(
    problemsOf(
      (i) => (i.aliases.aliases['usda-fdc:424242'] = { en: ['x'], hinglish: [], hi: [] }),
    ).join('\n'),
    /alias key usda-fdc:424242 names no record/,
  );
  assert.match(
    problemsOf((i) => (i.aliases.aliases['usda-fdc:1000'].hi = ['dal'])).join('\n'),
    /hi alias dal must contain Devanagari/,
  );
  assert.match(
    problemsOf((i) => (i.aliases.aliases['usda-fdc:1000'].en = ['दाल'])).join('\n'),
    /en alias .* must be Latin/,
  );
  assert.match(
    problemsOf((i) => (i.aliases.licence = 'ODbL-1.0')).join('\n'),
    /aliases licence must be LicenseRef-FitLog-Original/,
  );
});

test('ids derive from the source and the record id, never from the name (a rename cannot change an id)', () => {
  assert.notEqual(
    uuidv5('fitlog:catalogue:food-source:usda-fdc:1000'),
    uuidv5('fitlog:catalogue:food-source:open-food-facts:1000'),
  );
});

test('the 500 boundary: 499 distinct fails and names the count, exactly 500 passes', () => {
  assert.match(
    problemsOf((i) => (i.files['open-food-facts'].records.length = 199)).join('\n'),
    /only 499 distinct/,
  );
  const at500 = checkFoodContent(
    (() => {
      const input = base();
      input.files['open-food-facts'].records.length = 200;
      return input;
    })(),
  );
  assert.equal(at500.distinct, 500);
  assert.deepEqual(at500.problems, []);
});

test('a stated zero and a nutrient at its ceiling pass; NaN, Infinity and values above the ceiling fail', () => {
  const stated = (patch) =>
    problemsOf((input) => {
      const record = input.files['usda-fdc'].records[0];
      record.nutrients = { ...record.nutrients, ...patch };
    }).join('\n');
  assert.equal(stated({ kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 }), '');
  assert.equal(stated({ kcal: 900, protein: 100, carbs: 100, fat: 100, fibre: 100 }), '');
  assert.match(stated({ fat: Number.NaN }), /nutrients\.fat/);
  assert.match(stated({ fat: Number.POSITIVE_INFINITY }), /nutrients\.fat/);
  assert.match(stated({ kcal: 901 }), /nutrients\.kcal/);
  assert.match(stated({ protein: 100.01 }), /nutrients\.protein/);
});

test('a name and brand together make a food distinct: same name with another brand counts, the same pair does not', () => {
  const different = checkFoodContent(
    (() => {
      const input = base();
      input.files['open-food-facts'].records[1].name =
        input.files['open-food-facts'].records[0].name;
      return input;
    })(),
  );
  assert.deepEqual(different.problems, []);
  assert.equal(different.distinct, 600);
  assert.match(
    problemsOf((i) => {
      const [first, second] = i.files['open-food-facts'].records;
      second.name = first.name;
      second.brand = first.brand;
    }).join('\n'),
    /same food as/,
  );
});

test('a control character in a name fails', () => {
  assert.match(
    problemsOf((i) => (i.files['usda-fdc'].records[0].name = 'Dal\ntadka')).join('\n'),
    /name must be/,
  );
});

test('registry and file claims each fail on their own: sha256, photos, contents licence, attribution, reference quantity, sampled flag, unknown nutrient, source mismatch, alias language and length', () => {
  const cases = [
    ['sha256', (i) => delete i.files['usda-fdc'].datasets[0].sha256, /sha256/],
    ['photos', (i) => (i.registry['open-food-facts'].photos = 'bundled'), /photos/],
    [
      'contents licence',
      (i) => (i.registry['open-food-facts'].contentsLicence = 'CC0-1.0'),
      /contentsLicence/,
    ],
    ['attribution', (i) => delete i.registry['open-food-facts'].attribution.url, /attribution/],
    [
      'reference quantity',
      (i) => (i.files['usda-fdc'].records[0].referenceQuantity = 250),
      /referenceQuantity/,
    ],
    [
      'sampled flag',
      (i) => (i.files['usda-fdc'].records[0].reviewSampled = 'yes'),
      /reviewSampled/,
    ],
    [
      'unknown nutrient',
      (i) => (i.files['usda-fdc'].records[0].nutrients = { ...nutrients, sodium: 5 }),
      /unknown nutrient sodium/,
    ],
    ['source mismatch', (i) => (i.files['usda-fdc'].source = 'open-food-facts'), /source/],
    ['alias language', (i) => (i.aliases.aliases['usda-fdc:1000'].fr = ['x']), /fr/],
    ['alias length', (i) => (i.aliases.aliases['usda-fdc:1000'].en = ['x'.repeat(101)]), /alias/],
  ];
  for (const [name, mutate, pattern] of cases)
    assert.match(problemsOf(mutate).join('\n'), pattern, name);
});

test('the committed food content passes the check under node --test as well as the CLI, with at least 500 distinct records', () => {
  const out = checkFoodContent(readFoodContent());
  assert.deepEqual(out.problems, []);
  assert.ok(out.distinct >= MIN_DISTINCT, `${out.distinct} distinct`);
});
