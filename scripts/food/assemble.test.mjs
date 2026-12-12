import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assembleOff, assembleUsda, OFF_CAP, sampleIds } from './assemble.mjs';

const usda = (id, name, nutrients, extra = {}) => ({
  sourceRecordId: String(id),
  dataset: 'sr_legacy_food',
  sourceVersion: '2018-04',
  name,
  category: null,
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients,
  portions: [],
  selectionRule: 'pulses',
  ...extra,
});
const N = { kcal: 340, protein: 22, carbs: 57, fat: 1.5, fibre: null };

test('assembleUsda keeps passing records, counts each refusing rule, and never turns a null into 0', () => {
  const out = assembleUsda([
    usda(1, 'Lentils, raw', N),
    usda(2, 'Bad energy', { ...N, kcal: null }),
    usda(3, 'Mismatch food', { kcal: 900, protein: 5, carbs: 5, fat: 1, fibre: null }),
  ]);
  assert.deepEqual(
    out.records.map((r) => r.sourceRecordId),
    ['1'],
  );
  assert.equal(out.records[0].nutrients.fibre, null);
  assert.equal(out.counts.input, 3);
  assert.equal(out.counts.accepted, 1);
  assert.equal(
    Object.values(out.counts.refusedBy).reduce((a, b) => a + b, 0),
    2,
  );
});

const off = (code, name, brand, nutrients, extra = {}) => ({
  sourceRecordId: String(code),
  sourceVersion: '2026-12-12',
  sourceUrl: `https://world.openfoodfacts.org/product/${code}`,
  lastModified: '2025-01-01',
  name,
  brand,
  packQuantity: null,
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients,
  portions: [],
  ...extra,
});

test('assembleOff drops duplicates of name and brand, keeps the most complete first, and caps the subset deterministically', () => {
  const rows = [];
  for (let i = 0; i < OFF_CAP + 20; i += 1)
    rows.push(off(`89010000${String(i).padStart(5, '0')}`, `Product ${i} snack`, `Brand ${i}`, N));
  rows.push(off('8901999999999', 'Product 0 snack', 'Brand 0', { ...N, fibre: 3 }));
  const a = assembleOff(rows);
  const b = assembleOff([...rows].reverse());
  assert.equal(a.records.length, OFF_CAP);
  assert.deepEqual(
    a.records.map((r) => r.sourceRecordId),
    b.records.map((r) => r.sourceRecordId),
  );
  assert.equal(a.counts.duplicatesDropped, 1);
  assert.ok(a.counts.beyondCap >= 20);
  assert.ok(a.records.some((r) => r.sourceRecordId === '8901999999999'));
});

test('at the cap, products that name an Indian-cuisine food come before the rest, however complete the rest are', () => {
  const rows = [];
  for (let i = 0; i < OFF_CAP; i += 1)
    rows.push(
      off(
        `89020000${String(i).padStart(5, '0')}`,
        `Gadget ${i} bar`,
        `Brand ${i}`,
        { ...N, fibre: 4 },
        { portions: [{ name: '30 g', quantity: 30, unit: 'g' }] },
      ),
    );
  rows.push(off('8903000000001', 'Toor dal', '', N));
  const out = assembleOff(rows);
  assert.equal(out.records.length, OFF_CAP);
  assert.ok(out.records.some((r) => r.sourceRecordId === '8903000000001'));
});

test('assembleOff requires energy and all three macros stated for the subset; a record without them is not taken', () => {
  const out = assembleOff([
    off('8901000000001', 'Plain biscuit', 'Acme', { ...N, protein: null }),
    off('8901000000002', 'Plain rusk', 'Acme', N),
  ]);
  assert.deepEqual(
    out.records.map((r) => r.sourceRecordId),
    ['8901000000002'],
  );
  assert.equal(out.counts.notFullMacros, 1);
});

test('sampleIds picks the same ids every time and no more than asked', () => {
  const ids = Array.from({ length: 200 }, (_, i) => `id${i}`);
  assert.deepEqual(sampleIds(ids, 30, 'x'), sampleIds([...ids].reverse(), 30, 'x'));
  assert.equal(sampleIds(ids, 30, 'x').length, 30);
  assert.notDeepEqual(sampleIds(ids, 30, 'x'), sampleIds(ids, 30, 'y'));
  assert.equal(sampleIds(ids.slice(0, 5), 30, 'x').length, 5);
});
