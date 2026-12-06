import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  G17_REPLAY_API_URL,
  G17_REPLAY_PROJECT_ID,
  G17_REPLAY_SUITES,
  g17ReplayConfig,
  g17ReplayTarget,
  verify,
} from './replay-g17.mjs';
import { GYM_REPLAY_SUITES } from './replay-gym.mjs';
import { MUTATIONS } from './mutate-g17.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the mutation list.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');

test('the replay config has its own project id, the 570xx ports and no shared-stack port', () => {
  const text = g17ReplayConfig(shared);
  assert.match(text, new RegExp(`^project_id = "${G17_REPLAY_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.equal(/^\s*\w*port\s*=\s*56[4-9]\d\d\b/m.test(text), false);
  assert.match(text, /^port = 57021$/m);
  assert.equal(new URL(G17_REPLAY_API_URL).port, '57021');
});

test('the replay refuses a config that keeps a shared-stack port or uses another replay port', () => {
  assert.throws(() => g17ReplayConfig(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
  assert.throws(
    () => g17ReplayConfig(`${shared}\n[extra]\nport = 56821\n`),
    /another replay's port/,
  );
});

test('the replay target takes its project id and port base from the environment, and refuses anything that could be another stack', () => {
  assert.deepEqual(g17ReplayTarget({}), { id: 'fitlog_g17_replay', base: 57020 });
  assert.deepEqual(
    g17ReplayTarget({
      G17_REPLAY_PROJECT_ID: 'fitlog_g17fix_replay',
      G17_REPLAY_PORT_BASE: '57120',
    }),
    { id: 'fitlog_g17fix_replay', base: 57120 },
  );
  for (const id of [
    'fitlog_rebuild_20261017',
    'fitlog_g16_replay',
    'fitlog_mb1_replay',
    'fitlog_g17_replay_20261026',
    'fitlog_g17',
    'fitlog',
    'other_replay',
    'fitlog_g17A_replay',
    'fitlog_g17-x_replay',
    '',
  ])
    assert.throws(
      () => g17ReplayTarget({ G17_REPLAY_PROJECT_ID: id }),
      /disposable G17 replay name/,
      id,
    );
  assert.equal(g17ReplayTarget({ G17_REPLAY_PORT_BASE: '57000' }).base, 57000);
  assert.equal(g17ReplayTarget({ G17_REPLAY_PORT_BASE: '57990' }).base, 57990);
  for (const base of ['55320', '56920', '58020', '57025', '57000x', '', '-57020', '57999'])
    assert.throws(() => g17ReplayTarget({ G17_REPLAY_PORT_BASE: base }), /PORT_BASE/, base);
});

test('every suite of main and G16.api is in the list, rebound to this replay, and so are the G17.api suites', () => {
  const listed = G17_REPLAY_SUITES.map(([script]) => script);
  for (const [script] of GYM_REPLAY_SUITES) assert.ok(listed.includes(script), script);
  for (const name of ['finance', 'register', 'import', 'lifecycle'])
    assert.ok(listed.includes(`scripts/backend/verify-gym-${name}.mjs`), name);
  assert.ok(listed.includes('scripts/backend/verify-freeze-projection.mjs'));
  for (const name of ['identity', 'onboarding', 'auth-email', 'ac16', 'identity-guards'])
    assert.ok(listed.includes(`scripts/backend/verify-${name}.mjs`), name);
  assert.ok(listed.includes('scripts/backend/perf-register.mjs'));
  for (const [, ...args] of G17_REPLAY_SUITES) assert.deepEqual(args, [G17_REPLAY_API_URL]);
  assert.equal(new Set(listed).size, listed.length, 'no suite is listed twice');
});

test('package.json wires every G17.api suite into backend:test and the replay command', () => {
  const pkg = JSON.parse(readFileSync(`${REPO_ROOT}/package.json`, 'utf8'));
  for (const name of ['finance', 'register', 'import', 'lifecycle'])
    assert.ok(pkg.scripts['backend:test'].includes(`verify-gym-${name}.mjs`), name);
  assert.equal(
    pkg.scripts['backend:test:replay-g17'],
    'node scripts/backend/replay-g17.mjs verify',
  );
});

test('the mutation list names a distinct guard, a suite and a reason for each check', () => {
  assert.ok(MUTATIONS.length >= 20);
  assert.equal(new Set(MUTATIONS.map((m) => m.name)).size, MUTATIONS.length);
  for (const m of MUTATIONS) {
    assert.ok(['lifecycle', 'finance', 'import', 'register'].includes(m.suite), m.name);
    assert.ok(m.why.length > 10, m.name);
    if (m.kind === 'function') assert.notEqual(m.from, m.to, m.name);
  }
});

const quiet = () => ({ status: 0, stdout: '', stderr: '' });
const fresh = () => join(mkdtempSync(join(tmpdir(), 'g17-replay-test-')), 'replay');

test('verify runs every suite and the contract check, and always stops the replay', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args.includes('stop') ? 'stop' : args.includes('start') ? 'start' : 'other');
    return quiet();
  };
  const ran = [];
  const failed = verify(fresh(), {
    run,
    suite: (script) => (ran.push(script), 0),
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    fixtures: () => ({ problems: [], line: 'fixtures ok' }),
  });
  assert.deepEqual(failed, []);
  assert.equal(ran.length, G17_REPLAY_SUITES.length);
  assert.deepEqual(calls, ['start', 'stop']);
});

test('verify reports a failing suite and a contract mismatch, and still stops the replay', () => {
  const calls = [];
  const run = (command, args) => (calls.push(args.includes('stop') ? 'stop' : 'go'), quiet());
  const failed = verify(fresh(), {
    run,
    suite: (script) => (script.includes('lifecycle') ? 1 : 0),
    contracts: () => ({ problems: ['private.contracts differs'], line: '' }),
    fixtures: () => ({ problems: [], line: 'fixtures ok' }),
  });
  assert.deepEqual(failed, ['scripts/backend/verify-gym-lifecycle.mjs', 'verify-contracts']);
  assert.equal(calls.at(-1), 'stop');
});

test('verify reports a failing training.v1 SQL check', () => {
  const run = () => quiet();
  const failed = verify(fresh(), {
    run,
    suite: () => 0,
    contracts: () => ({ problems: [], line: '' }),
    fixtures: () => ({ problems: ['vector 3 failed'], line: '' }),
  });
  assert.deepEqual(failed, ['verify-fixtures']);
});

test('verify stops the replay even when a suite throws', () => {
  const calls = [];
  const run = (command, args) => (calls.push(args.includes('stop') ? 'stop' : 'go'), quiet());
  assert.throws(
    () =>
      verify(fresh(), {
        run,
        suite: () => {
          throw new Error('suite crashed');
        },
      }),
    /suite crashed/,
  );
  assert.equal(calls.at(-1), 'stop');
});
