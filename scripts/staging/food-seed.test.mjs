import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { foodId, readContent } from '../food/seed-sql.mjs';
import { buildFoodSeed, foodSeed, MAX_PART_BYTES, searchableFoods } from './food-seed.mjs';

// The staging food load: the three G14.data catalogue tables, plus the USDA records as catalogue rows of public.foods, which
// is what the app's food search reads. Open Food Facts (ODbL) is never copied into public.foods.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const content = () => readContent(pathToFileURL(`${ROOT}content/foods/`));

test('the committed content loads every record, and the USDA ones are searchable', () => {
  const seed = foodSeed(ROOT);
  const { usda, off } = content();
  assert.equal(seed.records, usda.records.length + off.records.length);
  assert.ok(seed.records >= 500);
  assert.equal(seed.searchable, usda.records.length);
});

/** The rows a part carries, and the table it loads them into. */
const tableOf = (part) => /insert into (public\.\w+)\(/.exec(part)?.[1];
const rowsOf = (part) => JSON.parse(part.split('$g14$')[1]);
const sent = (parts, table) =>
  parts.filter((part) => tableOf(part) === `public.${table}`).flatMap(rowsOf);

test('every part is one block, small enough to send, that only adds rows and then checks them', () => {
  const { parts } = foodSeed(ROOT);
  assert.ok(parts.length > 4, 'the load is split');
  for (const part of parts) {
    assert.match(part, /^do \$staging_food\$\ndeclare\n  seed jsonb := \$g14\$/);
    assert.match(part, /end \$staging_food\$;\n$/);
    assert.match(part, /\non conflict (\(id\) )?do nothing;\n/);
    assert.doesNotMatch(part, /\b(update|delete|truncate) (public\.|from|set)/i);
    assert.ok(
      part.includes(`raise exception 'food catalogue: ${tableOf(part)} does not hold`),
      tableOf(part),
    );
    assert.ok(Buffer.byteLength(part) <= MAX_PART_BYTES, `${Buffer.byteLength(part)} bytes`);
  }
});

test('no record is lost between the parts, and the tables are loaded in the order their keys need', () => {
  const { parts } = foodSeed(ROOT);
  const { usda, off } = content();
  assert.equal(sent(parts, 'food_source_usda').length, usda.records.length);
  assert.equal(sent(parts, 'food_source_off').length, off.records.length);
  assert.ok(sent(parts, 'food_catalogue_aliases').length > usda.records.length);
  assert.equal(sent(parts, 'foods').length, usda.records.length);
  assert.equal(new Set(sent(parts, 'foods').map((row) => row.id)).size, usda.records.length);
  assert.deepEqual(
    [...new Set(parts.map(tableOf))],
    [
      'public.food_source_usda',
      'public.food_source_off',
      'public.food_catalogue_aliases',
      'public.foods',
    ],
  );
});

test('a row that is missing or differs from content/foods fails its part', () => {
  const { parts } = foodSeed(ROOT);
  const of = (table) => parts.find((part) => tableOf(part) === `public.${table}`);
  // Every seeded column is compared, so a corrected value cannot be skipped by `on conflict do nothing` unnoticed.
  for (const column of ['name', 'aliases', 'nutrients', 'servings', 'source', 'source_version'])
    assert.match(of('foods'), new RegExp(`row\\([^)]*t\\.${column}\\b`), column);
  assert.match(of('foods'), /t\.id = x\.id and t\.owner_id is null and not t\.archived/);
  assert.match(of('food_source_usda'), /row\([^)]*t\.nutrients/);
  assert.match(of('food_source_off'), /row\([^)]*t\.barcode/);
  assert.match(of('food_catalogue_aliases'), /lower\(t\.alias\) = lower\(x\.alias\)/);
});

test('searchable foods are USDA only, owned by nobody, and each passes the schema the app reads rows with', async () => {
  const { foodSchema } = await tsImport('../../packages/domain/src/models.ts', import.meta.url);
  const rows = searchableFoods(content());
  const off = new Set(
    content().off.records.map((r) => foodId('open-food-facts', r.sourceRecordId)),
  );
  for (const row of rows) {
    assert.ok(!off.has(row.id), 'no Open Food Facts record is copied into public.foods');
    // The row as PostgREST returns it, mapped as apps/mobile/src/data/api.ts maps it: one failure breaks the whole load.
    const stored = { ...row, owner_id: null, micronutrients: {}, archived: false };
    foodSchema.parse({
      ...stored,
      ownerId: stored.owner_id,
      referenceQuantity: stored.reference_quantity,
      referenceUnit: stored.reference_unit,
      sourceVersion: stored.source_version,
    });
    assert.match(
      row.source,
      /^USDA FoodData Central .*licence CC0-1\.0; https:\/\/fdc\.nal\.usda\.gov\//,
    );
  }
});

test('a searchable food carries its Hindi and Hinglish aliases once each, never its own name, and grams portions', () => {
  const usda = {
    retrievedOn: '2026-11-30',
    records: [
      {
        sourceRecordId: '1',
        sourceVersion: '2018-04',
        name: 'Rice, white',
        nutrients: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: null },
        portions: [{ name: '1 cup', quantity: 158, unit: 'g' }],
      },
    ],
  };
  const [row] = searchableFoods({
    usda,
    aliases: {
      aliases: {
        'usda-fdc:1': { en: ['rice, white', 'Chawal'], hinglish: ['chawal'], hi: ['चावल'] },
      },
    },
  });
  assert.deepEqual(row.aliases, ['Chawal', 'चावल']);
  assert.deepEqual(row.servings, [{ name: '1 cup', quantity: 158, unit: 'g' }]);
  assert.equal(row.nutrients.fibre, null);
  assert.equal(row.version, 1);
  assert.deepEqual(searchableFoods({ usda, aliases: { aliases: {} } })[0].aliases, []);
});

test('content with fewer than 500 records is refused', () => {
  const whole = content();
  const few = {
    ...whole,
    usda: { ...whole.usda, records: whole.usda.records.slice(0, 1) },
    off: { ...whole.off, records: whole.off.records.slice(0, 498) },
    aliases: { aliases: {} },
  };
  assert.throws(() => buildFoodSeed(few), /499 food records, fewer than 500/);
});
