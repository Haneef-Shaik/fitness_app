import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { projectId, REPO_ROOT } from './local-stack.mjs';
import {
  REPLAY_API_URL,
  REPLAY_PROJECT_ID,
  REPLAY_SUITES,
  replayConfig,
  verify,
} from './replay-g14.mjs';
import { REPLAY_PROJECT_ID as MB1_REPLAY_PROJECT_ID } from './replay-project.mjs';
import { REPLAY_PROJECT_ID as MB2_REPLAY_PROJECT_ID } from './replay-plans.mjs';
import { REPLAY_PROJECT_ID as MB5_REPLAY_PROJECT_ID } from './replay-food.mjs';

// Pure checks of G14.data's replay plumbing. Nothing here reaches Docker, Supabase or the network.
const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test('the G14.data replay gets its own project id and 598xx ports, and no shared-stack or other replay port survives', () => {
  const replay = replayConfig(shared);
  assert.equal(projectId(replay), REPLAY_PROJECT_ID);
  assert.notEqual(REPLAY_PROJECT_ID, projectId(shared));
  assert.notEqual(REPLAY_PROJECT_ID, MB1_REPLAY_PROJECT_ID);
  assert.notEqual(REPLAY_PROJECT_ID, MB2_REPLAY_PROJECT_ID);
  assert.notEqual(REPLAY_PROJECT_ID, MB5_REPLAY_PROJECT_ID);
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.doesNotMatch(replay, /=\s*(?:56[456]|585|599|600)\d\d\b/);
  assert.match(replay, /^port = 59821$/m);
  assert.equal(REPLAY_API_URL, 'http://127.0.0.1:59821');
});

test('a 553xx port, or one in another replay range, that the replay does not map is refused', () => {
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 55399\n`), /shared-stack port/);
  assert.throws(
    () => replayConfig(`${shared}\n[future]\nsmtp_port = 56433\n`),
    /another replay's port/,
  );
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 58533\n`), /another replay's port/);
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 59933\n`), /another replay's port/);
});

test('verify loads the catalogue seed after the start and before any suite, and a failed seed still stops the replay', () => {
  const order = [];
  const run = (command, args) => {
    order.push(args[2]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-g14-test-'));
  try {
    verify(join(scratch, 'a'), {
      run,
      seed: () => order.push('seed'),
      suite: () => (order.push('suite'), 0),
    });
    assert.deepEqual(order, ['start', 'seed', 'suite', 'suite', 'suite', 'stop']);
    order.length = 0;
    assert.throws(
      () =>
        verify(join(scratch, 'b'), {
          run,
          seed: () => {
            throw new Error('seed failed');
          },
          suite: () => 0,
        }),
      /seed failed/,
    );
    assert.deepEqual(order, ['start', 'stop']);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('verify always stops the replay, even when a suite fails or the start fails', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args[2]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-mb5-test-'));
  try {
    const failed = verify(join(scratch, 'a'), {
      run,
      seed: () => 0,
      suite: (script) => (script.includes('guards') ? 1 : 0),
    });
    assert.deepEqual(failed, ['scripts/backend/verify-catalogue-guards.mjs']);
    assert.deepEqual(calls, ['start', 'stop']);
    const stops = [];
    assert.throws(
      () =>
        verify(join(scratch, 'b'), {
          run: (command, args) => {
            stops.push(args[2]);
            return { status: args[2] === 'start' ? 1 : 0, stdout: '', stderr: '' };
          },
          seed: () => 0,
          suite: () => 0,
        }),
      /supabase start failed/,
    );
    assert.deepEqual(stops, ['start', 'stop']);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  assert.equal(REPLAY_SUITES.length, 3);
});
