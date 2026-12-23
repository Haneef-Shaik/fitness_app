import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import {
  create,
  flagsMayBeSwitched,
  PL9_API_URL,
  PL9_PROJECT_ID,
  PL9_SUITES,
  pl9Config,
  stop,
} from './replay-pl9.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the PL-9 replay has its own project and ports, never the shared stack's", () => {
  const out = pl9Config(config);
  assert.match(out, new RegExp(`^project_id = "${PL9_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 64900 && port < 65000),
    `ports ${ports}`,
  );
  assert.throws(() => pl9Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('flags are switched on a replay or in CI, never on the shared local stack', () => {
  assert.equal(flagsMayBeSwitched('http://127.0.0.1:55321', {}), false);
  assert.equal(flagsMayBeSwitched('http://127.0.0.1:55321', { GITHUB_ACTIONS: 'false' }), false);
  assert.equal(flagsMayBeSwitched('http://127.0.0.1:55321', { GITHUB_ACTIONS: 'true' }), true);
  assert.equal(flagsMayBeSwitched(PL9_API_URL, {}), true);
});

test('the PL-9 replay sets only the test provider, and stop refuses any other directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pl9-replay-test-'));
  try {
    create(dir);
    assert.equal(readFileSync(join(dir, 'supabase/functions/.env'), 'utf8'), 'AI_PROVIDER=test\n');
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the PL-9 replay project/);
    assert.equal(
      PL9_SUITES.every(([, url]) => url === PL9_API_URL),
      true,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
