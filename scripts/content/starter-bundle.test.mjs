import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadCatalogue } from './catalogue.mjs';
import { buildStarterTemplates } from './templates.mjs';

// The app carries the starter programmes as a generated file, so it can offer them with no server table. This holds the
// file to content/. Regenerate after a content change:
//   node scripts/content/build-seed.mjs templates > apps/mobile/src/features/training/programmes/starter-programmes.generated.json
const BUNDLE = new URL(
  '../../apps/mobile/src/features/training/programmes/starter-programmes.generated.json',
  import.meta.url,
);

test('the app bundle of starter programmes is what content/ builds', () => {
  assert.deepEqual(
    JSON.parse(readFileSync(BUNDLE, 'utf8')),
    JSON.parse(JSON.stringify(buildStarterTemplates(loadCatalogue()))),
  );
});

test('no starter needs a band exercise: the staging seed leaves the band records out', () => {
  const catalogue = loadCatalogue();
  const bands = new Set(catalogue.exercises.filter((e) => e.category === 'band').map((e) => e.id));
  assert.ok(bands.size > 0);
  const used = buildStarterTemplates(catalogue).flatMap((programme) =>
    programme.days.flatMap((day) => day.exercises.map((item) => item.exercise.id)),
  );
  assert.deepEqual(
    used.filter((id) => bands.has(id)),
    [],
  );
});
