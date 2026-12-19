import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { projectId, REPO_ROOT } from '../backend/local-stack.mjs';
import { JOURNEY_API_URL, JOURNEY_PROJECT_ID } from './config.mjs';
import { journeyConfig, readKeys, stackCommand } from './stack.mjs';

// Pure checks of the journey replay plumbing. Nothing here reaches Docker, Supabase or the network.
const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test('the journey replay gets its own project id and 586xx ports, and no shared port survives', () => {
  const replay = journeyConfig(shared);
  assert.equal(projectId(replay), JOURNEY_PROJECT_ID);
  assert.equal(JOURNEY_PROJECT_ID, 'fitlog_qa11_replay');
  assert.notEqual(JOURNEY_PROJECT_ID, projectId(shared));
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.match(replay, /^port = 58621$/m);
  assert.equal(JOURNEY_API_URL, 'http://127.0.0.1:58621');
  for (const [, port] of replay.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm))
    assert.match(port, /^586\d\d$/, `port ${port} is outside 586xx`);
});

test('a port the journey replay does not map, or a project id it cannot set, is refused', () => {
  assert.throws(() => journeyConfig(`${shared}\n[future]\nport = 55399\n`), /outside 586xx/);
  assert.throws(() => journeyConfig(`${shared}\n[future]\nsmtp_port = 56633\n`), /outside 586xx/);
  assert.throws(() => journeyConfig(shared.replace(/^project_id = .*$/m, '')), /project_id/);
});

test('every supabase command names the replay directory and refuses a directory that is not the replay', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa11-stack-test-'));
  try {
    mkdirSync(join(dir, 'supabase'));
    writeFileSync(join(dir, 'supabase/config.toml'), shared);
    assert.throws(() => stackCommand(['status'], dir), /not the QA-11 journey replay/);
    writeFileSync(join(dir, 'supabase/config.toml'), journeyConfig(shared));
    const args = stackCommand(['status', '-o', 'json'], dir);
    assert.deepEqual(args.slice(0, 5), ['exec', 'supabase', 'status', '-o', 'json']);
    assert.deepEqual(args.slice(-2), ['--workdir', dir]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('keys are read only from the replay API URL, and a status for another stack is refused', () => {
  const status = {
    API_URL: JOURNEY_API_URL,
    PUBLISHABLE_KEY: 'sb_publishable_x',
    SECRET_KEY: 'sb_secret_y',
  };
  assert.deepEqual(readKeys(JSON.stringify(status)), {
    apiUrl: JOURNEY_API_URL,
    publishableKey: 'sb_publishable_x',
    secretKey: 'sb_secret_y',
  });
  assert.throws(
    () => readKeys(JSON.stringify({ ...status, API_URL: 'http://127.0.0.1:55321' })),
    /refusing/,
  );
  assert.throws(() => readKeys(JSON.stringify({ ...status, SECRET_KEY: '' })), /keys/);
  // The error never echoes the status text, which holds keys.
  assert.throws(
    () => readKeys('not json sb_secret_leak'),
    (error) => !error.message.includes('sb_secret_leak'),
  );
});

// QA-3: a second run of the suite on its own port block, so two goals never share a replay, a proxy or a port.
import { spawnSync } from 'node:child_process';
const configWith = (env) =>
  spawnSync(
    process.execPath,
    [
      '-e',
      "import('./scripts/journeys/config.mjs').then((c)=>console.log(JSON.stringify([c.JOURNEY_API_URL,c.PROXY_PORT,c.CONTROL_PORT,c.JOURNEY_PROJECT_ID])))",
    ],
    { env: { ...process.env, ...env }, encoding: 'utf8' },
  );

test('a block at either end of the allowed range works', () => {
  for (const block of ['560', '654']) {
    const run = configWith({ JOURNEY_PORT_BLOCK: block });
    assert.equal(run.status, 0, block);
  }
});

test('JOURNEY_PORT_BLOCK and JOURNEY_PROJECT_ID move the whole suite to another block', () => {
  const run = configWith({ JOURNEY_PORT_BLOCK: '629', JOURNEY_PROJECT_ID: 'fitlog_qa3_replay' });
  assert.equal(run.status, 0);
  assert.deepEqual(JSON.parse(run.stdout), [
    'http://127.0.0.1:62921',
    62931,
    62932,
    'fitlog_qa3_replay',
  ]);
});

test('the shared stack block and a malformed block or project id are refused', () => {
  for (const env of [
    { JOURNEY_PORT_BLOCK: '553' },
    { JOURNEY_PORT_BLOCK: '62' },
    { JOURNEY_PORT_BLOCK: '543' },
    { JOURNEY_PORT_BLOCK: '546' },
    { JOURNEY_PORT_BLOCK: '559' },
    { JOURNEY_PORT_BLOCK: '655' },
    { JOURNEY_PORT_BLOCK: '999' },
    { JOURNEY_PROJECT_ID: 'fitlog_qa3' },
    { JOURNEY_PROJECT_ID: 'supabase_replay' },
  ])
    assert.notEqual(configWith(env).status, 0, JSON.stringify(env));
});
