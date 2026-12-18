import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  AP1_API_URL,
  AP1_PROJECT_ID,
  AP1_SUITES,
  ap1Config,
  verify,
} from './replay-ap1.mjs';
import { MUTATIONS } from './mutate-ap1.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the mutation list.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');

test('the replay config has its own project id, the 618xx ports and no shared-stack port', () => {
  const text = ap1Config(shared);
  assert.equal(AP1_PROJECT_ID, 'fitlog_ap1_replay');
  assert.match(text, new RegExp(`^project_id = "${AP1_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.match(text, /^port = 61821$/m);
  assert.equal(new URL(AP1_API_URL).port, '61821');
  for (const port of text.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm))
    assert.ok(Number(port[1]) >= 61820 && Number(port[1]) <= 61829, `port ${port[1]} is in 6182x`);
});

test('the replay refuses a config that keeps a shared-stack port or uses another replay port', () => {
  assert.throws(() => ap1Config(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
  for (const port of [56821, 57021, 59021, 60021, 61021, 61519, 61530, 61621, 61719, 61919])
    assert.throws(
      () => ap1Config(`${shared}\n[extra]\nport = ${port}\n`),
      /another replay's port/,
    );
});

test('the suite list holds every suite whose route goes through the recreated router, bound to this replay, and the manage suite', () => {
  const scripts = AP1_SUITES.map(([script]) => script);
  for (const name of [
    'verify-plans',
    'verify-schedule',
    'verify-snapshots',
    'verify-plans-guards',
    'verify-food',
    'verify-diary',
    'verify-food-guards',
    'verify-history',
    'verify-logging',
    'verify-set-merge',
    'verify-body',
    'verify-manage',
  ])
    assert.ok(scripts.includes(`scripts/backend/${name}.mjs`), name);
  for (const [, ...rest] of AP1_SUITES) assert.deepEqual(rest, [AP1_API_URL]);
});

test('every guard mutation names a real suite and the function it breaks, and is unique', () => {
  assert.ok(MUTATIONS.length >= 20);
  assert.equal(new Set(MUTATIONS.map((m) => m.name)).size, MUTATIONS.length);
  for (const m of MUTATIONS) assert.ok(m.suite && m.expect && m.name, m.name);
});

test('verify builds the replay, runs every suite, reports failures, and always stops it', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'ap1-test-')), 'replay');
  const calls = [];
  const failed = verify(dir, {
    run: (command, args) => {
      calls.push(args[2]);
      return { status: 0, stdout: '', stderr: '' };
    },
    suite: (script) => (script.endsWith('verify-manage.mjs') ? 1 : 0),
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    lint: () => 0,
  });
  assert.deepEqual(failed, ['scripts/backend/verify-manage.mjs']);
  assert.deepEqual(calls, ['start', 'stop']);
  const lintFailed = verify(join(mkdtempSync(join(tmpdir(), 'ap1-test-')), 'replay'), {
    run: () => ({ status: 0, stdout: '', stderr: '' }),
    suite: () => 0,
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    lint: () => 1,
  });
  assert.deepEqual(lintFailed, ['backend:lint']);
});
