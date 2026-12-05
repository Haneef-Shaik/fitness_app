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
} from './replay-plans.mjs';
import { REPLAY_PROJECT_ID as MB1_REPLAY_PROJECT_ID } from './replay-project.mjs';

// Pure checks of MB-2's replay plumbing. Nothing here reaches Docker, Supabase or the network.
const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test('the MB-2 replay gets its own project id and 565xx ports, and no shared or MB-1 port survives', () => {
  const replay = replayConfig(shared);
  assert.equal(projectId(replay), REPLAY_PROJECT_ID);
  assert.notEqual(REPLAY_PROJECT_ID, projectId(shared));
  assert.notEqual(REPLAY_PROJECT_ID, MB1_REPLAY_PROJECT_ID);
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.doesNotMatch(replay, /=\s*564\d\d\b/);
  assert.match(replay, /^port = 56521$/m);
  assert.equal(REPLAY_API_URL, 'http://127.0.0.1:56521');
});

test('a 553xx or 564xx port the replay does not map is refused', () => {
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 55399\n`), /shared-stack port/);
  assert.throws(() => replayConfig(`${shared}\n[future]\nsmtp_port = 56433\n`), /MB-1 replay port/);
});

test('verify always stops the replay, even when a suite fails or the start fails', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args[2]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-mb2-test-'));
  try {
    const failed = verify(join(scratch, 'a'), {
      run,
      suite: (script) => (script.includes('schedule') ? 1 : 0),
    });
    assert.deepEqual(failed, ['scripts/backend/verify-schedule.mjs']);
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
  assert.equal(REPLAY_SUITES.length, 4);
});
