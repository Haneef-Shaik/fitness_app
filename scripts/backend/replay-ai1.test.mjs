import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { assertSourcesExist } from './mutate-ai1.mjs';
import { AI1_API_URL, AI1_PROJECT_ID, AI1_SUITES, ai1Config, create, stop } from './replay-ai1.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the replay config has its own project and ports, never the shared stack's", () => {
  const out = ai1Config(config);
  assert.match(out, new RegExp(`^project_id = "${AI1_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 65300 && port < 65400),
    `ports ${ports}`,
  );
  assert.throws(() => ai1Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('create copies no developer secret, sets only the test provider, and stop refuses any other directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai1-replay-test-'));
  try {
    create(dir);
    assert.equal(readFileSync(join(dir, 'supabase/functions/.env'), 'utf8'), 'AI_PROVIDER=test\n');
    assert.deepEqual(
      readdirSync(join(dir, 'supabase/functions')).filter((name) => name.startsWith('.env')),
      ['.env'],
    );
    assert.throws(() => create(dir), /not empty/);
    const ran = [];
    stop(dir, (...args) => {
      ran.push(args);
      return { status: 0 };
    });
    assert.equal(ran.length, 1);
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the AI-1 replay project/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the replay runs the ledger suite and then the deployed function', () => {
  assert.deepEqual(
    AI1_SUITES.map(([script, url]) => [script, url]),
    [
      ['scripts/backend/verify-ai.mjs', AI1_API_URL],
      ['scripts/backend/verify-ai-replay.mjs', AI1_API_URL],
      ['scripts/backend/verify-ai-function.mjs', AI1_API_URL],
    ],
  );
});

test("every source mutation's text is in its file", () => {
  assertSourcesExist();
});

test('the suite that also runs on the shared stack switches no guard off', () => {
  const shared = readFileSync(join(REPO_ROOT, 'scripts/backend/verify-ai.mjs'), 'utf8');
  assert.doesNotMatch(shared, /disable trigger|drop trigger|session_replication_role/i);
});
