import assert from 'node:assert/strict';
import { test } from 'node:test';

// PL-1 demonstration only: this check fails on purpose to show that a red check blocks the merge.
// This branch is never merged and is deleted after the demonstration.
test('PL-1 demo: a deliberately failing check', () => {
  assert.equal(1 + 1, 3);
});
