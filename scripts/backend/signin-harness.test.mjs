import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  codeFromMail,
  containerLogs,
  database,
  logContainers,
  mailedCodeLength,
  secretRegistry,
} from './signin-harness.mjs';

// The sign-in suite's helpers. Nothing here reaches Docker, Supabase or the network.
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-signin-'));
  mkdirSync(join(dir, 'supabase'));
  writeFileSync(join(dir, 'supabase/config.toml'), 'project_id = "fitlog_unit"\n');
  return dir;
};

test('the secret registry keeps distinct non-empty values', () => {
  const secrets = secretRegistry();
  secrets.add('a');
  secrets.add('a');
  secrets.add('');
  secrets.add(undefined);
  assert.deepEqual(secrets.all(), ['a']);
});

test('a code is read from the text or the HTML of a mail, and a mail without one is an error', () => {
  assert.equal(codeFromMail('Your code\n\n*06483512*\n'), '06483512');
  assert.equal(codeFromMail('<p><strong>12345678</strong></p>'), '12345678');
  assert.equal(codeFromMail('a code from a server set to six *123456*'), '123456');
  assert.throws(() => codeFromMail('too short *12345*'), /No sign-in code/);
  assert.throws(() => codeFromMail('too long *123456789*'), /No sign-in code/);
});

test('ageing codes refuses anything but a uuid and a plain interval, so no text reaches the SQL', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args);
    return args.includes('status')
      ? { status: 0, stdout: JSON.stringify({ API_URL: 'http://127.0.0.1:60721' }), stderr: '' }
      : { status: 0, stdout: '', stderr: '' };
  };
  const dir = project();
  try {
    const db = database({ projectDir: dir, expectedApiUrl: 'http://127.0.0.1:60721', run });
    assert.throws(() => db.ageCodes("x'; drop table auth.users; --", '3 hours'), /user id/);
    assert.throws(
      () => db.ageCodes('2d3a9f7e-0000-4000-8000-000000000000', "1 hour'; --"),
      /interval/,
    );
    db.ageCodes('2d3a9f7e-0000-4000-8000-000000000000', '3 hours');
    assert.match(calls.at(-1).join(' '), /interval '3 hours'/);
    assert.throws(
      () => database({ projectDir: dir, expectedApiUrl: 'http://127.0.0.1:60722', run }),
      /Refusing to run against/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('log containers are named from the database container, and unreadable logs come back empty', () => {
  assert.deepEqual(logContainers('supabase_db_fitlog_x'), [
    'supabase_auth_fitlog_x',
    'supabase_kong_fitlog_x',
    'supabase_rest_fitlog_x',
  ]);
  assert.equal(
    containerLogs('c', 'now', () => ({ status: 1, stdout: 'x', stderr: 'y' })),
    '',
  );
  assert.match(
    containerLogs('c', 'now', () => ({ status: 0, stdout: 'out', stderr: 'err' })),
    /out\nerr/,
  );
});

test('the length of a mailed code is the one the running Auth is set to, and only one the app accepts', () => {
  const asked = [];
  const answering =
    (stdout, status = 0) =>
    (command, args) => {
      asked.push([command, ...args]);
      return { status, stdout, stderr: '' };
    };
  const container = 'supabase_db_fitlog_x';
  for (const length of [6, 8])
    assert.equal(mailedCodeLength(container, answering(`${length}\n`)), length);
  assert.deepEqual(asked[0], [
    'docker',
    'exec',
    'supabase_auth_fitlog_x',
    'printenv',
    'GOTRUE_MAILER_OTP_LENGTH',
  ]);
  for (const bad of [answering('4\n'), answering('10\n'), answering(''), answering('8', 1)])
    assert.throws(() => mailedCodeLength(container, bad), /code length/);
});
