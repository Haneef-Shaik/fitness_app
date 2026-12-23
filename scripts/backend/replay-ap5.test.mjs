import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { projectId, REPO_ROOT } from './local-stack.mjs';
import { AP5_API_URL, AP5_PROJECT_ID, AP5_SUITES, ap5Config } from './replay-ap5.mjs';
import { MUTATIONS } from './mutate-ap5.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the
// mutation list.

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test('the replay config has its own project id, the 6546x ports and no shared-stack port', () => {
  const out = ap5Config(config);
  assert.equal(projectId(out), AP5_PROJECT_ID);
  const ports = [...out.matchAll(/^\s*\w*port\s*=\s*(\d+)/gm)].map((m) => Number(m[1]));
  assert.ok(ports.length >= 5);
  assert.deepEqual(
    ports.filter((port) => (port >= 55300 && port < 55400) || port > 65535),
    [],
  );
  assert.ok(ports.includes(Number(new URL(AP5_API_URL).port)));
  assert.throws(() => ap5Config(`${config}\n[extra]\nport = 55399\n`), /shared-stack port/);
});

test('every suite is bound to the replay and the parity suite is among them', () => {
  assert.ok(AP5_SUITES.every(([, url]) => url === AP5_API_URL));
  assert.ok(AP5_SUITES.some(([script]) => script.endsWith('verify-parity.mjs')));
});

test('every mutation names the check that must notice it, once', () => {
  assert.equal(new Set(MUTATIONS.map((m) => m.name)).size, MUTATIONS.length);
  assert.ok(MUTATIONS.every((m) => m.expect.length > 0));
});
