import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { projectId, REPO_ROOT } from './local-stack.mjs';
import {
  EXCLUDED,
  REPLAY_API_URL,
  REPLAY_PROJECT_ID,
  REPLAY_SUITES,
  replayConfig,
  verify,
} from './replay-account.mjs';
import { REPLAY_PROJECT_ID as MB1_REPLAY_PROJECT_ID } from './replay-project.mjs';
import { REPLAY_PROJECT_ID as MB2_REPLAY_PROJECT_ID } from './replay-plans.mjs';
import { REPLAY_PROJECT_ID as MB3_REPLAY_PROJECT_ID } from './replay-logging.mjs';
import { REPLAY_PROJECT_ID as MB4_REPLAY_PROJECT_ID } from './replay-history.mjs';
import { REPLAY_PROJECT_ID as MB5_REPLAY_PROJECT_ID } from './replay-food.mjs';
import { REPLAY_PROJECT_ID as MB6_REPLAY_PROJECT_ID } from './replay-body.mjs';

// Pure checks of MB-7's replay plumbing. Nothing here reaches Docker, Supabase or the network.
const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const ok = { problems: [], line: 'ok' };

test('the MB-7 replay gets its own project id and 588xx ports, and no shared or other replay port survives', () => {
  const replay = replayConfig(shared);
  assert.equal(projectId(replay), REPLAY_PROJECT_ID);
  for (const other of [
    projectId(shared),
    MB1_REPLAY_PROJECT_ID,
    MB2_REPLAY_PROJECT_ID,
    MB3_REPLAY_PROJECT_ID,
    MB4_REPLAY_PROJECT_ID,
    MB5_REPLAY_PROJECT_ID,
    MB6_REPLAY_PROJECT_ID,
  ])
    assert.notEqual(REPLAY_PROJECT_ID, other);
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.doesNotMatch(replay, /=\s*(56[4-9]\d\d|57\d\d\d|580\d\d|582\d\d|584\d\d|590\d\d)\b/);
  assert.match(replay, /^port = 58821$/m);
  assert.equal(REPLAY_API_URL, 'http://127.0.0.1:58821');
});

test('a 553xx port, or one in another replay range, that the replay does not map is refused', () => {
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 55399\n`), /shared-stack port/);
  for (const port of ['56433', '56933', '57120', '58021', '58221', '58421', '59021'])
    assert.throws(
      () => replayConfig(`${shared}\n[future]\nsmtp_port = ${port}\n`),
      /another replay's port/,
      port,
    );
});

test('the replay keeps the Storage API and the Edge runtime, which erasure and the photo suite need', () => {
  const excluded = EXCLUDED.split(',');
  for (const kept of ['storage-api', 'edge-runtime']) assert.ok(!excluded.includes(kept), kept);
  for (const off of ['studio', 'realtime', 'imgproxy']) assert.ok(excluded.includes(off), off);
});

test('verify always stops the replay, even when a suite or a check fails or the start fails', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args[2]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-mb7-test-'));
  try {
    const failed = verify(join(scratch, 'a'), {
      run,
      suite: (script) => (script.includes('erasure') ? 1 : 0),
      contracts: () => ok,
      fixtures: () => ({ problems: ['a vector failed'] }),
      bodyFixtures: () => ok,
    });
    assert.deepEqual(failed, ['scripts/backend/verify-erasure.mjs', 'verify-fixtures']);
    assert.deepEqual(calls, ['start', 'stop']);
    const stops = [];
    assert.throws(
      () =>
        verify(join(scratch, 'b'), {
          run: (command, args) => {
            stops.push(args[2]);
            return { status: args[2] === 'start' ? 1 : 0, stdout: '', stderr: '' };
          },
          suite: () => 0,
          contracts: () => ok,
          fixtures: () => ok,
          bodyFixtures: () => ok,
        }),
      /supabase start failed/,
    );
    assert.deepEqual(stops, ['start', 'stop']);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("the replay runs MB-7's suites first, then the member, identity and gym suites whose functions or keys it changes", () => {
  const names = REPLAY_SUITES.map(([script]) => script);
  assert.deepEqual(names.slice(0, 3), [
    'scripts/backend/verify-account.mjs',
    'scripts/backend/verify-erasure.mjs',
    'scripts/backend/verify-inbox.mjs',
  ]);
  for (const name of [
    'verify-timezone',
    'verify-worker-crash',
    'verify-photos',
    'verify-body',
    'verify-identity',
    'verify-onboarding',
    'verify-gym',
    'verify-gym-tenancy',
    'verify-gym-roles',
    'verify-gym-jobs',
    'verify-gym-finance',
    'verify-gym-lifecycle',
  ])
    assert.ok(names.includes(`scripts/backend/${name}.mjs`), name);
  assert.equal(new Set(names).size, names.length);
  for (const [, url] of REPLAY_SUITES) assert.equal(url, REPLAY_API_URL);
});
