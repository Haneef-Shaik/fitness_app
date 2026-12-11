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
} from './replay-history.mjs';
import { REPLAY_PROJECT_ID as MB1_REPLAY_PROJECT_ID } from './replay-project.mjs';
import { REPLAY_PROJECT_ID as MB2_REPLAY_PROJECT_ID } from './replay-plans.mjs';
import { REPLAY_PROJECT_ID as MB3_REPLAY_PROJECT_ID } from './replay-logging.mjs';
import { REPLAY_PROJECT_ID as MB5_REPLAY_PROJECT_ID } from './replay-food.mjs';

// Pure checks of MB-4's replay plumbing. Nothing here reaches Docker, Supabase or the network.
const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const ok = { problems: [], line: 'ok' };

test('the MB-4 replay gets its own project id and 582xx ports, and no shared or other replay port survives', () => {
  const replay = replayConfig(shared);
  assert.equal(projectId(replay), REPLAY_PROJECT_ID);
  for (const other of [
    projectId(shared),
    MB1_REPLAY_PROJECT_ID,
    MB2_REPLAY_PROJECT_ID,
    MB3_REPLAY_PROJECT_ID,
    MB5_REPLAY_PROJECT_ID,
  ])
    assert.notEqual(REPLAY_PROJECT_ID, other);
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.doesNotMatch(replay, /=\s*(56[4-9]\d\d|57\d\d\d|580\d\d|590\d\d)\b/);
  assert.match(replay, /^port = 58221$/m);
  assert.equal(REPLAY_API_URL, 'http://127.0.0.1:58221');
});

test('a 553xx port, or one in another replay range, that the replay does not map is refused', () => {
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 55399\n`), /shared-stack port/);
  for (const port of ['56433', '56933', '57120', '58021', '59021'])
    assert.throws(
      () => replayConfig(`${shared}\n[future]\nsmtp_port = ${port}\n`),
      /another replay's port/,
      port,
    );
});

test('verify always stops the replay, even when a suite or a check fails or the start fails', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args[2]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const scratch = mkdtempSync(join(tmpdir(), 'fitlog-mb4-test-'));
  try {
    const failed = verify(join(scratch, 'a'), {
      run,
      suite: (script) => (script.includes('history') ? 1 : 0),
      contracts: () => ok,
      fixtures: () => ({ problems: ['a vector failed'] }),
    });
    assert.deepEqual(failed, ['scripts/backend/verify-history.mjs', 'verify-fixtures']);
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
        }),
      /supabase start failed/,
    );
    assert.deepEqual(stops, ['start', 'stop']);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("the replay runs MB-4's suite first and the suites whose routes its router passes through", () => {
  const names = REPLAY_SUITES.map(([script]) => script);
  assert.equal(names[0], 'scripts/backend/verify-history.mjs');
  for (const name of ['verify-logging', 'verify-plans', 'verify-schedule', 'verify-food'])
    assert.ok(names.includes(`scripts/backend/${name}.mjs`), name);
  for (const [, url] of REPLAY_SUITES) assert.equal(url, REPLAY_API_URL);
});
