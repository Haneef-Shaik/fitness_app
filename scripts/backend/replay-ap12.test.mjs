import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import {
  AP12_API_URL,
  AP12_PROJECT_ID,
  AP12_SUITES,
  ap12Config,
  create,
  stop,
} from './replay-ap12.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the AP-12 replay has its own project and ports, never the shared stack's", () => {
  const out = ap12Config(config);
  assert.match(out, new RegExp(`^project_id = "${AP12_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 64300 && port < 64400),
    `ports ${ports}`,
  );
  assert.throws(() => ap12Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('the AP-12 replay sets only the test provider, and stop refuses any other directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ap12-replay-test-'));
  try {
    create(dir);
    assert.equal(readFileSync(join(dir, 'supabase/functions/.env'), 'utf8'), 'AI_PROVIDER=test\n');
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the AP-12 replay project/);
    assert.equal(
      AP12_SUITES.every(([, url]) => url === AP12_API_URL),
      true,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
