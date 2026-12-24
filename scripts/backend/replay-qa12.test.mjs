import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import {
  backendSuites,
  create,
  QA12_PROJECT_ID,
  qa12Config,
  stop,
  verify,
} from './replay-qa12.mjs';

const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test("the QA-12 replay has its own project and ports, never the shared stack's", () => {
  const out = qa12Config(config);
  assert.match(out, new RegExp(`^project_id = "${QA12_PROJECT_ID}"$`, 'm'));
  const ports = [...out.matchAll(/^\s*(?:port|shadow_port|inspector_port)\s*=\s*(\d+)/gm)].map(
    (m) => Number(m[1]),
  );
  assert.ok(ports.length >= 6);
  assert.ok(
    ports.every((port) => port >= 64200 && port < 64300),
    `ports ${ports}`,
  );
  assert.throws(() => qa12Config(`${config}\n[x]\nport = 55399\n`), /shared-stack port/);
});

test('the QA-12 replay sets only the test AI provider, and stop refuses any other directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa12-replay-test-'));
  try {
    create(dir);
    assert.equal(readFileSync(join(dir, 'supabase/functions/.env'), 'utf8'), 'AI_PROVIDER=test\n');
    assert.throws(() => stop(REPO_ROOT, () => ({ status: 0 })), /Not the QA-12 replay project/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the replay runs every verify suite of pnpm backend:test, and stops after a failure', () => {
  const suites = backendSuites();
  const chain = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).scripts[
    'backend:test'
  ];
  assert.equal(suites.length, chain.match(/node scripts\/backend\/verify[\w-]*\.mjs/g).length);
  assert.ok(suites.includes('verify') && suites.includes('verify-ops'));
  const commands = [];
  const dir = mkdtempSync(join(tmpdir(), 'qa12-replay-test-'));
  try {
    const failed = verify(dir, {
      run: (_command, args) => (commands.push(args[2]), { status: 0 }),
      suite: (name) => (name === 'verify-ai' ? 1 : 0),
    });
    assert.deepEqual(failed, ['verify-ai']);
    assert.deepEqual(commands, ['start', 'stop']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
