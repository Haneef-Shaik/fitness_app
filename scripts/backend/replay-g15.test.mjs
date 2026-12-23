import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { create, G15_API_URL, G15_PROJECT_ID, G15_SUITES, g15Config, stop } from './replay-g15.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the G15 replay has its own project and ports, never the shared stack's", () => {
  const out = g15Config(config);
  assert.match(out, new RegExp(`^project_id = "${G15_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 65200 && port < 65300),
    `ports ${ports}`,
  );
  assert.throws(() => g15Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('the G15 replay serves the store webhook, and only it, without a member token', () => {
  const out = g15Config(config);
  assert.equal(out.match(/^\[functions\.billing-webhook-v1\]/gm)?.length, 1);
  assert.match(out, /\[functions\.billing-webhook-v1\]\nverify_jwt = false/);
  assert.doesNotMatch(out, /\[functions\.store-v1\]\nverify_jwt = false/);
  assert.equal(g15Config(out).match(/^\[functions\.billing-webhook-v1\]/gm)?.length, 1);
});

test('the G15 replay sets only the test AI provider, and stop refuses any other directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'g15-replay-test-'));
  try {
    create(dir);
    assert.equal(readFileSync(join(dir, 'supabase/functions/.env'), 'utf8'), 'AI_PROVIDER=test\n');
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the G15 replay project/);
    assert.equal(
      G15_SUITES.every(([, url]) => url === G15_API_URL),
      true,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
