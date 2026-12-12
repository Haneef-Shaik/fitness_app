import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isIndiaRow, OFF_COLUMNS, pickColumns } from './off-extract.mjs';

test('isIndiaRow: only a product sold in India (countries_tags lists en:india) qualifies', () => {
  assert.equal(isIndiaRow({ countries_tags: 'en:india' }), true);
  assert.equal(isIndiaRow({ countries_tags: 'en:france,en:india,en:nepal' }), true);
  assert.equal(isIndiaRow({ countries_tags: 'en:indiana' }), false);
  assert.equal(isIndiaRow({ countries_tags: 'en:france' }), false);
  assert.equal(isIndiaRow({ countries_tags: '' }), false);
  assert.equal(isIndiaRow({}), false);
});

test('pickColumns keeps only the named columns: no image, photo or contributor field is ever carried', () => {
  assert.ok(OFF_COLUMNS.every((name) => !/image|photo|creator|owner|editors/i.test(name)));
  const row = { code: '1', image_url: 'https://x/y.jpg', creator: 'someone', product_name: 'Dal' };
  assert.deepEqual(pickColumns(row), { code: '1', product_name: 'Dal' });
});
