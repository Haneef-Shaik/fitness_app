import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { projectId, REPO_ROOT } from './local-stack.mjs';
import {
  create,
  REPLAY_API_URL,
  REPLAY_PROJECT_ID,
  REPLAY_SUITES,
  replayConfig,
  runSuites,
  start,
  verify,
} from './replay-auth.mjs';
import { REPLAY_PROJECT_ID as MB1_REPLAY_PROJECT_ID } from './replay-project.mjs';
import { REPLAY_PROJECT_ID as MB2_REPLAY_PROJECT_ID } from './replay-plans.mjs';
import { REPLAY_PROJECT_ID as MB5_REPLAY_PROJECT_ID } from './replay-food.mjs';

// Pure checks of SC-5's replay plumbing. Nothing here reaches Docker, Supabase or the network.
const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test('the SC-5 replay gets its own project id and 569xx ports, and no shared or other replay port survives', () => {
  const replay = replayConfig(shared);
  assert.equal(projectId(replay), REPLAY_PROJECT_ID);
  for (const other of [
    projectId(shared),
    MB1_REPLAY_PROJECT_ID,
    MB2_REPLAY_PROJECT_ID,
    MB5_REPLAY_PROJECT_ID,
  ])
    assert.notEqual(REPLAY_PROJECT_ID, other);
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.doesNotMatch(replay, /=\s*56[4-8]\d\d\b/);
  assert.match(replay, /^port = 56921$/m);
  assert.match(replay, /^shadow_port = 56920$/m);
  assert.equal(REPLAY_API_URL, 'http://127.0.0.1:56921');
});

test('the replay adds the fake OIDC slot and keeps the app redirect, and changes nothing else about linking', () => {
  const replay = replayConfig(shared);
  assert.match(
    replay,
    /\[auth\.external\.keycloak\]\nenabled = true\nclient_id = "fitlog-local-test"/,
  );
  assert.match(replay, /url = "http:\/\/host\.docker\.internal:56930"/);
  assert.match(replay, /skip_nonce_check = false\n\n\[auth\.web3\.solana\]/);
  assert.match(replay, /"fitlog:\/\/auth\/callback"/);
  assert.match(replay, /^enable_manual_linking = false$/m);
  assert.throws(
    () => replayConfig(shared.replace(/^\[auth\.web3\.solana\]$/m, '')),
    /auth config was not applied/,
  );
  assert.throws(
    () => replayConfig(shared.replace('"fitlog://auth/callback",', '')),
    /app redirect/,
  );
});

test('a port in the shared range, or in another replay range, that the replay does not map is refused', () => {
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 55399\n`), /shared-stack port/);
  for (const port of [56433, 56533, 56633])
    assert.throws(
      () => replayConfig(`${shared}\n[future]\nsmtp_port = ${port}\n`),
      /another replay's port/,
    );
});

test('create refuses a directory that is not empty, and start refuses a project that is not this replay', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-sc5-test-'));
  try {
    const dir = create(join(scratch, 'ok'));
    assert.equal(
      projectId(readFileSync(join(dir, 'supabase/config.toml'), 'utf8')),
      REPLAY_PROJECT_ID,
    );
    assert.throws(() => create(dir), /not empty/);
    const calls = [];
    start(dir, (command, args) => (calls.push(args[2]), { status: 0, stdout: '', stderr: '' }));
    assert.deepEqual(calls, ['start']);
    // The repository's own supabase/ is the shared stack: the guard must refuse it.
    assert.throws(() => start(REPO_ROOT, () => ({ status: 0 })), /Not the SC-5 replay project/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('verify always stops the replay, even when a suite fails or the start fails', () => {
  const calls = [];
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-sc5-test-'));
  try {
    const failed = verify(join(scratch, 'a'), {
      run: (command, args) => (calls.push(args[2]), { status: 0, stdout: '', stderr: '' }),
      suite: (script) => (script.includes('onboarding') ? 1 : 0),
    });
    assert.deepEqual(failed, ['scripts/backend/verify-onboarding.mjs']);
    assert.deepEqual(calls, ['start', 'stop']);
    const stops = [];
    assert.throws(
      () =>
        verify(join(scratch, 'b'), {
          run: (command, args) => (
            stops.push(args[2]),
            { status: args[2] === 'start' ? 1 : 0, stdout: '', stderr: '' }
          ),
          suite: () => 0,
        }),
      /supabase start failed/,
    );
    assert.deepEqual(stops, ['start', 'stop']);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('every suite is bound to the replay API URL and gets the project directory first', () => {
  assert.equal(REPLAY_SUITES.length, 3);
  for (const [, url] of REPLAY_SUITES) assert.equal(url, REPLAY_API_URL);
  const seen = [];
  runSuites('/some/dir', (script, args) => (seen.push([script, ...args]), 0));
  assert.deepEqual(
    seen.map(([, dir, url]) => [dir, url]),
    REPLAY_SUITES.map(() => ['/some/dir', REPLAY_API_URL]),
  );
});
