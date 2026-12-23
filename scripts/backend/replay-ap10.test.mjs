import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import {
  AP10_API_URL,
  AP10_PROJECT_ID,
  AP10_SUITES,
  ap10Config,
  create,
  stop,
} from './replay-ap10.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the AP-10 replay has its own project and ports, never the shared stack's", () => {
  const out = ap10Config(config);
  assert.match(out, new RegExp(`^project_id = "${AP10_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 64600 && port < 64700),
    `ports ${ports}`,
  );
  assert.throws(() => ap10Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('stop refuses any directory that is not the AP-10 replay, and every suite is bound to it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ap10-replay-test-'));
  try {
    create(dir);
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the AP-10 replay project/);
    assert.equal(
      AP10_SUITES.every(([, url]) => url === AP10_API_URL),
      true,
    );
    assert.equal(AP10_SUITES[0][0], 'scripts/backend/verify-health-weight.mjs');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
