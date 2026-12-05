import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  GYM_REPLAY_API_URL,
  GYM_REPLAY_PROJECT_ID,
  GYM_REPLAY_SUITES,
  gymReplayConfig,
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
