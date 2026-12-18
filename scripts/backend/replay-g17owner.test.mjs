import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  G17OWNER_API_URL,
  G17OWNER_PROJECT_ID,
  G17OWNER_SUITES,
  g17ownerConfig,
  verify,
} from './replay-g17owner.mjs';
import { MUTATIONS } from './mutate-g17owner.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the mutation list.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');

test('the replay config has its own project id, the 615xx ports and no shared-stack port', () => {
  const text = g17ownerConfig(shared);
  assert.equal(G17OWNER_PROJECT_ID, 'fitlog_g17o_replay');
  assert.match(text, new RegExp(`^project_id = "${G17OWNER_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.match(text, /^port = 61521$/m);
  assert.equal(new URL(G17OWNER_API_URL).port, '61521');
  for (const port of text.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm))
    assert.ok(Number(port[1]) >= 61520 && Number(port[1]) <= 61529, `port ${port[1]} is in 6152x`);
});

test('the replay refuses a config that keeps a shared-stack port or uses another replay port', () => {
  assert.throws(() => g17ownerConfig(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
  for (const port of [56821, 57021, 59021, 60021, 61021, 61519, 61530, 61621])
    assert.throws(
      () => g17ownerConfig(`${shared}\n[extra]\nport = ${port}\n`),
      /another replay's port/,
    );
});

test('the suite list holds every suite that sends a gym command, bound to this replay, and the owner suite', () => {
  const scripts = G17OWNER_SUITES.map(([script]) => script);
  for (const name of [
    'verify-gym',
    'verify-freezes',
    'verify-gym-tenancy',
    'verify-gym-finance',
    'verify-gym-register',
    'verify-gym-import',
    'verify-gym-lifecycle',
    'verify-plans',
    'verify-food',
    'verify-gym-owner',
  ])
    assert.ok(scripts.includes(`scripts/backend/${name}.mjs`), name);
  assert.equal(scripts.includes('scripts/backend/perf-register.mjs'), false);
  for (const [, ...rest] of G17OWNER_SUITES) assert.deepEqual(rest, [G17OWNER_API_URL]);
});

test('every guard mutation names a real suite and the function it breaks, and is unique', () => {
  assert.ok(MUTATIONS.length >= 6);
  assert.equal(new Set(MUTATIONS.map((m) => m.name)).size, MUTATIONS.length);
  for (const m of MUTATIONS) assert.ok(m.suite && m.why && m.name, m.name);
});

test('verify builds the replay, runs every suite, reports failures, and always stops it', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'g17o-test-')), 'replay');
  const calls = [];
  const failed = verify(dir, {
    run: (command, args) => {
      calls.push(args[2]);
      return { status: 0, stdout: '', stderr: '' };
    },
    suite: (script) => (script.endsWith('verify-gym-owner.mjs') ? 1 : 0),
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    lint: () => 0,
  });
  assert.deepEqual(failed, ['scripts/backend/verify-gym-owner.mjs']);
  assert.deepEqual(calls, ['start', 'stop']);
  const lintFailed = verify(join(mkdtempSync(join(tmpdir(), 'g17o-test-')), 'replay'), {
    run: () => ({ status: 0, stdout: '', stderr: '' }),
    suite: () => 0,
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    lint: () => 1,
  });
  assert.deepEqual(lintFailed, ['backend:lint']);
});
