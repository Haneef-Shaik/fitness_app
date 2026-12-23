import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { localConfigProblems } from './auth-config.mjs';
import { projectId, REPO_ROOT } from './local-stack.mjs';
import {
  REPLAY_API_URL,
  REPLAY_PROJECT_ID,
  REPLAY_SUITES,
  replayConfig,
  verify,
} from './replay-g13.mjs';
import { REPLAY_PROJECT_ID as MERGE_REPLAY_PROJECT_ID } from './replay-merge.mjs';
import { REPLAY_PROJECT_ID as MB1_REPLAY_PROJECT_ID } from './replay-project.mjs';

// Pure checks of G13.test's replay plumbing. Nothing here reaches Docker, Supabase or the network.
const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test('the G13.test replay gets its own project id and 607xx ports, and no shared port survives', () => {
  const replay = replayConfig(shared);
  assert.equal(projectId(replay), REPLAY_PROJECT_ID);
  assert.notEqual(REPLAY_PROJECT_ID, projectId(shared));
  assert.notEqual(REPLAY_PROJECT_ID, MB1_REPLAY_PROJECT_ID);
  assert.notEqual(REPLAY_PROJECT_ID, MERGE_REPLAY_PROJECT_ID);
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.match(replay, /^port = 60721$/m);
  assert.equal(REPLAY_API_URL, 'http://127.0.0.1:60721');
});

test('any port of five digits outside 607xx that the replay does not map is refused, including 553xx and other replays', () => {
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 55399\n`), /shared-stack port/);
  assert.throws(
    () => replayConfig(`${shared}\n[future]\nsmtp_port = 56633\n`),
    /another replay's port/,
  );
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 60021\n`), /another replay's port/);
});

test('the replay keeps sign-in by mobile number off, and the email templates it exists to test', () => {
  const replay = replayConfig(shared);
  assert.deepEqual(localConfigProblems(replay), []);
  assert.match(replay, /^\[auth\.email\.template\.magic_link\]$/m);
});

test('verify always stops the replay, even when a suite fails or the start fails', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args[2]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-g13-test-'));
  try {
    const failed = verify(join(scratch, 'a'), {
      run,
      suite: (script) => (script.includes('signin') ? 1 : 0),
    });
    assert.deepEqual(failed, ['scripts/backend/verify-signin.mjs']);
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
        }),
      /supabase start failed/,
    );
    assert.deepEqual(stops, ['start', 'stop']);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  assert.equal(REPLAY_SUITES[0][0], 'scripts/backend/verify-signin.mjs');
  assert.ok(REPLAY_SUITES.length >= 4, 'the identity suites run on the same replay');
});
