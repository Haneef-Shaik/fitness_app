import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { assertExpectsExist } from './mutate-pl6.mjs';
import { create, pl6Config, PL6_API_URL, PL6_PROJECT_ID, PL6_SUITES, stop } from './replay-pl6.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the replay config has its own project and ports, never the shared stack's", () => {
  const out = pl6Config(config);
  assert.match(out, new RegExp(`^project_id = "${PL6_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 64200 && port < 64300),
    `ports ${ports}`,
  );
  assert.throws(() => pl6Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('create refuses a directory in use, and stop refuses a directory that is not this replay', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pl6-replay-test-'));
  try {
    create(dir);
    assert.throws(() => create(dir), /not empty/);
    const ran = [];
    stop(dir, (...args) => {
      ran.push(args);
      return { status: 0 };
    });
    assert.equal(ran.length, 1);
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the PL-6 replay project/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the replay runs the push suite first and every mutation names a check that exists', () => {
  assert.deepEqual(PL6_SUITES[0], ['scripts/backend/verify-push.mjs', PL6_API_URL]);
  assert.ok(PL6_SUITES.some(([script]) => script.endsWith('verify-erasure.mjs')));
  assertExpectsExist();
});
