import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { assertExpectsExist } from './mutate-pl10.mjs';
import { create, pl10Config, PL10_API_URL, PL10_SUITES, stop } from './replay-pl10.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the replay config has its own project and ports, never the shared stack's", () => {
  const out = pl10Config(config);
  assert.match(out, /^project_id = "fitlog_pl10_replay"$/m);
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 64800 && port < 64900),
    `ports ${ports}`,
  );
  assert.throws(() => pl10Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('create refuses a directory in use, and stop refuses a directory that is not this replay', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pl10-replay-test-'));
  try {
    create(dir);
    assert.throws(() => create(dir), /not empty/);
    const ran = [];
    stop(dir, (...args) => {
      ran.push(args);
      return { status: 0 };
    });
    assert.equal(ran.length, 1);
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the PL-10 replay project/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the replay runs the analytics suite first, then the commands it measures, erasure and the guards', () => {
  assert.deepEqual(PL10_SUITES[0], ['scripts/backend/verify-analytics.mjs', PL10_API_URL]);
  for (const name of [
    'verify-logging',
    'verify-set-merge',
    'verify-erasure',
    'verify-account',
    'verify-plans-guards',
    'verify-food-guards',
  ])
    assert.ok(
      PL10_SUITES.some(([script]) => script === `scripts/backend/${name}.mjs`),
      name,
    );
});

test('every mutation names a check that exists', () => assertExpectsExist());
