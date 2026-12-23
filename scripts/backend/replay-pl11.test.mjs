import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { assertExpectsExist } from './mutate-pl11.mjs';
import { create, pl11Config, PL11_API_URL, PL11_SUITES, stop } from './replay-pl11.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the replay config has its own project and ports, never the shared stack's", () => {
  const out = pl11Config(config);
  assert.match(out, /^project_id = "fitlog_pl11_replay"$/m);
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 65000 && port < 65100),
    `ports ${ports}`,
  );
  assert.throws(() => pl11Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('create refuses a directory in use, and stop refuses a directory that is not this replay', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pl11-replay-test-'));
  try {
    create(dir);
    assert.throws(() => create(dir), /not empty/);
    const ran = [];
    stop(dir, (...args) => {
      ran.push(args);
      return { status: 0 };
    });
    assert.equal(ran.length, 1);
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the PL-11 replay project/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every mutation names a check that exists', () => assertExpectsExist());

test('the replay runs the erasure-status suite first, then erasure and the anonymous-access guards', () => {
  assert.deepEqual(PL11_SUITES[0], ['scripts/backend/verify-erasure-status.mjs', PL11_API_URL]);
  for (const name of [
    'verify-erasure',
    'verify-account',
    'verify-plans-guards',
    'verify-food-guards',
  ])
    assert.ok(
      PL11_SUITES.some(([script]) => script === `scripts/backend/${name}.mjs`),
      name,
    );
});
