import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// PL-2 scope: "apps/mobile/.env.example listing every EXPO_PUBLIC_* variable". Every EXPO_PUBLIC_ name the app's own
// source or config reads must be listed in the example file, and the example file must never hold a value that looks
// like a secret. Metro inlines these names into the bundle, so an unlisted one is a setting nobody can find.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const NAME = /EXPO_PUBLIC_[A-Z0-9_]+/g;
const SOURCE_DIRS = ['apps/mobile/src'];
const SOURCE_FILES = ['apps/mobile/app.config.ts'];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) && !/__tests__|\.test\./.test(path))
      yield path;
  }
}

/** The EXPO_PUBLIC_ names a set of source texts read. */
export function namesIn(texts) {
  return [...new Set(texts.flatMap((text) => text.match(NAME) ?? []))].sort();
}

/** The names listed in an env example, as an assignment on a line of their own (a commented-out one still counts). */
export function listedNames(example) {
  return [
    ...new Set(
      example
        .split('\n')
        .map((line) => line.match(/^#?\s*(EXPO_PUBLIC_[A-Z0-9_]+)=/)?.[1])
        .filter(Boolean),
    ),
  ].sort();
}

/** The names a source reads that the example does not list. */
export function unlisted(texts, example) {
  const listed = new Set(listedNames(example));
  return namesIn(texts).filter((name) => !listed.has(name));
}

const sources = () => [
  ...SOURCE_DIRS.flatMap((dir) => [...walk(join(ROOT, dir))]).map((path) =>
    readFileSync(path, 'utf8'),
  ),
  ...SOURCE_FILES.map((path) => readFileSync(join(ROOT, path), 'utf8')),
];
const example = () => readFileSync(join(ROOT, 'apps/mobile/.env.example'), 'utf8');

test('unlisted names are found from the text, so the check can fail', () => {
  assert.deepEqual(unlisted(['process.env.EXPO_PUBLIC_A, EXPO_PUBLIC_B'], 'EXPO_PUBLIC_A=\n'), [
    'EXPO_PUBLIC_B',
  ]);
  assert.deepEqual(unlisted(['EXPO_PUBLIC_A'], '# EXPO_PUBLIC_A=1\n'), []);
  assert.deepEqual(unlisted(['EXPO_PUBLIC_A'], 'EXPO_PUBLIC_A_LONGER=\n'), ['EXPO_PUBLIC_A']);
});

test('every EXPO_PUBLIC_ name the app reads is listed in apps/mobile/.env.example', () => {
  const texts = sources();
  assert.ok(namesIn(texts).length >= 8, 'the scan must find the app names, or it proves nothing');
  assert.deepEqual(unlisted(texts, example()), []);
});

test('the example file holds no privileged or secret-looking value', () => {
  const values = example()
    .split('\n')
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => line.slice(line.indexOf('=') + 1).trim());
  for (const value of values) {
    assert.doesNotMatch(value, /sb_secret_|service_role|eyJ[\w-]{10,}\.[\w-]{10,}\./);
  }
  assert.doesNotMatch(example(), /SERVICE_ROLE|SUPABASE_SECRET/);
});
