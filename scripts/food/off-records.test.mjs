import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOffRecord, REFUSAL } from './off-records.mjs';

const row = {
  code: '8901030895555',
  url: 'https://world-en.openfoodfacts.org/product/8901030895555/x',
  last_modified_t: '1700000000',
  product_name: 'TOOR DAL',
  quantity: '500 g',
  brands: 'Tata Sampann,Tata',
  categories_tags: 'en:plant-based-foods,en:legumes',
  countries_tags: 'en:india',
  serving_size: '30 g',
  serving_quantity: '30',
  'energy-kcal_100g': '340',
  proteins_100g: '22',
  carbohydrates_100g: '57',
  fat_100g: '1.5',
  fiber_100g: '',
};
const build = (patch = {}) => buildOffRecord({ ...row, ...patch }, '2026-12-12');

test('a solid Indian product becomes a record with the pack serving, null fibre and its own provenance', () => {
  const { record } = build();
  assert.equal(record.sourceRecordId, '8901030895555');
  assert.equal(record.name, 'Toor dal');
  assert.equal(record.brand, 'Tata Sampann');
  assert.equal(record.sourceVersion, '2026-12-12');
  assert.equal(record.sourceUrl, 'https://world.openfoodfacts.org/product/8901030895555');
  assert.equal(record.lastModified, '2023-11-14');
  assert.deepEqual(record.nutrients, { kcal: 340, protein: 22, carbs: 57, fat: 1.5, fibre: null });
  assert.deepEqual(record.portions, [{ name: '30 g', quantity: 30, unit: 'g' }]);
  assert.equal(record.referenceUnit, 'g');
});

test('no image, photo or contributor value is carried into a record', () => {
  const { record } = build({ image_url: 'https://x/y.jpg', creator: 'someone' });
  assert.ok(!JSON.stringify(record).match(/jpg|image|someone/i));
});

test('a liquid product is refused: the dump states grams, so a millilitre pack would turn 1 ml into 1 g', () => {
  assert.equal(build({ quantity: '1 l' }).refusal, REFUSAL.liquid);
  assert.equal(build({ quantity: '200 ml' }).refusal, REFUSAL.liquid);
  assert.equal(
    build({ quantity: '', categories_tags: 'en:beverages,en:juices' }).refusal,
    REFUSAL.liquid,
  );
  assert.equal(build({ quantity: '500 g' }).refusal, undefined);
});

test('a product with a non-Indian barcode (not GS1 890) is refused even when also sold in India', () => {
  assert.equal(build({ code: '0070074692951' }).refusal, REFUSAL.foreign);
  assert.equal(build({ code: '3017620422003' }).refusal, REFUSAL.foreign);
  assert.equal(build({ code: '8901030895555' }).refusal, undefined);
});

test('a bad barcode or a missing name is refused', () => {
  assert.equal(build({ code: 'abc' }).refusal, REFUSAL.code);
  assert.equal(build({ product_name: '  ' }).refusal, REFUSAL.name);
});

test('a millilitre serving on a solid product yields no portion, not a gram portion', () => {
  assert.deepEqual(build({ serving_size: '250 ml', serving_quantity: '250' }).record.portions, []);
});
