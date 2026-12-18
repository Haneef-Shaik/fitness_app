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
  numberPool,
  plus,
  screenLeaks,
  secretRegistry,
  testNumbers,
} from './signin-harness.mjs';

// G13.test: the sign-in suite's helpers. Nothing here reaches Docker, Supabase or the network.
const project = (otp) => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-signin-'));
  mkdirSync(join(dir, 'supabase'));
  writeFileSync(
    join(dir, 'supabase/config.toml'),
    `project_id = "fitlog_unit"\n[auth.sms.test_otp]\n${otp}`,
  );
  return dir;
};
const many = (n, code = '111111') =>
  Array.from({ length: n }, (_, i) => `91555019900${i} = "${code}"`).join('\n');

test('the test numbers and the single fixed code come from the project config', () => {
  const dir = project(many(6));
  try {
    const { numbers, code } = testNumbers(dir);
    assert.equal(numbers.length, 6);
    assert.equal(code, '111111');
    assert.equal(plus(numbers[0]), `+${numbers[0]}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('too few numbers, or more than one code, stop the suite before it runs', () => {
  const few = project(many(3));
  const mixed = project(`${many(5)}\n915550199009 = "222222"`);
  try {
    assert.throws(() => testNumbers(few), /too few/);
    assert.throws(() => testNumbers(mixed), /one fixed code/);
  } finally {
    rmSync(few, { recursive: true, force: true });
    rmSync(mixed, { recursive: true, force: true });
  }
});

test('the pool hands each number out once and says when it has run out', () => {
  const next = numberPool(['1', '2']);
  assert.equal(next(), '1');
  assert.equal(next(), '2');
  assert.throws(() => next(), /ran out/);
});

test('the secret registry keeps distinct non-empty values', () => {
  const secrets = secretRegistry();
  secrets.add('a');
  secrets.add('a');
  secrets.add('');
  secrets.add(undefined);
  assert.deepEqual(secrets.all(), ['a']);
});

test('a code is read from the text or the HTML of a mail, and a mail without one is an error', () => {
  assert.equal(codeFromMail('Your code\n\n*064835*\n'), '064835');
  assert.equal(codeFromMail('<p><strong>123456</strong></p>'), '123456');
  assert.throws(() => codeFromMail('no code here 12345'), /No six-digit code/);
});

test('ageing codes refuses anything but a uuid and a plain interval, so no text reaches the SQL', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args);
    return args.includes('status')
      ? { status: 0, stdout: JSON.stringify({ API_URL: 'http://127.0.0.1:60721' }), stderr: '' }
      : { status: 0, stdout: '', stderr: '' };
  };
  const dir = project(many(6));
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

test('screenLeaks finds a fixture number or code on a screen in any typed form, and nothing else', () => {
  const numbers = ['915550199991', '915550199992'];
  const code = '135790';
  const clean = [
    'Enter your code',
    'We sent a 6-digit code to +91 ••••••9991',
    'Resend in 59 s',
    '2026-12-18',
    '',
  ];
  assert.deepEqual(screenLeaks(clean, { numbers, code }), []);
  const forms = [
    '5550199991',
    '+915550199991',
    '+91 5550199991',
    '555 019 9991',
    '91-5550199991',
    'tel 5550199992.',
  ];
  for (const text of forms)
    assert.deepEqual(screenLeaks([text], { numbers, code }), ['a test number'], text);
  assert.deepEqual(screenLeaks(['135790', 'code 135 790'], { numbers, code }), ['the test code']);
  assert.deepEqual(screenLeaks(['x 5550199991 135790'], { numbers, code }).sort(), [
    'a test number',
    'the test code',
  ]);
  // a longer digit run that merely contains them is not them
  assert.deepEqual(screenLeaks(['id 11357907', '25550199991'], { numbers, code }), []);
});
