import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  GYM_REPLAY_API_URL,
  GYM_REPLAY_PROJECT_ID,
  GYM_REPLAY_SUITES,
  gymReplayConfig,
  verify,
} from './replay-gym.mjs';
import { PERMISSIONS } from './gym-fixtures.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite and the permission fixture's shape.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');

test('the replay config has its own project id and no shared-stack port', () => {
  const text = gymReplayConfig(shared);
  assert.match(text, new RegExp(`^project_id = "${GYM_REPLAY_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.match(text, /^port = 56821$/m);
  assert.equal(new URL(GYM_REPLAY_API_URL).port, '56821');
});

test('the replay refuses a config that keeps a shared-stack port', () => {
  assert.throws(() => gymReplayConfig(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
});

test('every gym suite is in the replay list', () => {
  const listed = JSON.stringify(GYM_REPLAY_SUITES);
  for (const name of [
    'verify-gym.mjs',
    'verify-freezes.mjs',
    'verify-gym-tenancy.mjs',
    'verify-gym-roles.mjs',
    'verify-gym-jobs.mjs',
    'verify-plans.mjs',
    'verify-schedule.mjs',
    'verify-snapshots.mjs',
    'verify-plans-guards.mjs',
    'verify-food.mjs',
    'verify-diary.mjs',
    'verify-food-guards.mjs',
  ])
    assert.ok(listed.includes(name), name);
});

test('the permission fixture names the retired trainer role only as retired', () => {
  assert.deepEqual(PERMISSIONS.retiredRoles, ['trainer']);
  assert.equal(JSON.stringify(PERMISSIONS.commands).includes('trainer'), false);
  assert.equal(PERMISSIONS.roleValues.includes('trainer'), false);
  assert.deepEqual(PERMISSIONS.dashboardFields.front_desk, [
    'activeMembers',
    'date',
    'visitsToday',
  ]);
});

const quiet = () => ({ status: 0, stdout: '', stderr: '' });
const fresh = () => join(mkdtempSync(join(tmpdir(), 'g16-replay-test-')), 'replay');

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
  });
  assert.deepEqual(failed, []);
  assert.equal(ran.length, GYM_REPLAY_SUITES.length);
  assert.deepEqual(calls, ['start', 'stop']);
});

test('verify reports a failing suite and a contract mismatch, and still stops the replay', () => {
  const calls = [];
  const run = (command, args) => (calls.push(args.includes('stop') ? 'stop' : 'go'), quiet());
  const failed = verify(fresh(), {
    run,
    suite: (script) => (script.includes('tenancy') ? 1 : 0),
    contracts: () => ({ problems: ['private.contracts differs'], line: '' }),
  });
  assert.deepEqual(failed, ['scripts/backend/verify-gym-tenancy.mjs', 'verify-contracts']);
  assert.equal(calls.at(-1), 'stop');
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
