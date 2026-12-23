import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadCatalogue, MOVEMENTS } from './catalogue.mjs';
import { movementMapSource, OUTPUT } from './movement-map.mjs';

// AP-11: the app reads each catalogue exercise's movement pattern from a generated file. A content change that is not
// regenerated would leave suggestions filtering on stale movements, so the committed file must equal the generator.

const catalogue = loadCatalogue();

test('the committed movement map is exactly what the content generates', () => {
  assert.equal(readFileSync(OUTPUT, 'utf8'), movementMapSource(catalogue));
});

test('every catalogue exercise id maps to its content movement', () => {
  const source = movementMapSource(catalogue);
  const entries = new Map(
    [...source.matchAll(/^ {2}'([0-9a-f-]{36})': '([a-z_]+)',$/gm)].map((m) => [m[1], m[2]]),
  );
  assert.equal(entries.size, catalogue.exercises.length);
  for (const exercise of catalogue.exercises)
    assert.equal(entries.get(exercise.id), exercise.movement, exercise.slug);
});

test('the generated type names every movement the content may use', () => {
  const source = movementMapSource(catalogue);
  for (const movement of MOVEMENTS) assert.match(source, new RegExp(`'${movement}'`));
});
