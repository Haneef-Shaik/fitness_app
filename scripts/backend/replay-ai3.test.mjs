import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { AI3_API_URL, AI3_PROJECT_ID, AI3_SUITES, ai3Config, create, stop } from './replay-ai3.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the AI-3 replay has its own project and ports, never the shared stack's", () => {
  const out = ai3Config(config);
  assert.match(out, new RegExp(`^project_id = "${AI3_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 64100 && port < 64200),
    `ports ${ports}`,
  );
  assert.throws(() => ai3Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('the AI-3 replay sets only the test provider, and stop refuses any other directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai3-replay-test-'));
  try {
    create(dir);
    assert.equal(readFileSync(join(dir, 'supabase/functions/.env'), 'utf8'), 'AI_PROVIDER=test\n');
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the AI-3 replay project/);
    assert.equal(
      AI3_SUITES.every(([, url]) => url === AI3_API_URL),
      true,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
