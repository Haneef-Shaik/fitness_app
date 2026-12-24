import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { phoneSignInProblems } from './auth-config.mjs';
import { checkAuthConfig, main, repoFiles } from './check-auth-config.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// Mobile-number sign-in is off (owner, 21 Dec 2026, OD23-PH): the CI step that keeps it off in supabase/config.toml and in the
// hosted production settings.
const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const reading = (text) => ({ read: () => text });
const problemsOf = (text) => checkAuthConfig(reading(text)).join('\n');
/** The committed config with one `key = value` line of one table replaced. */
const set = (table, key, value) => {
  const start = config.indexOf(`[${table}]\n`);
  assert.ok(start >= 0, `config.toml has no [${table}]`);
  const head = config.slice(0, start);
  const rest = config.slice(start);
  return head + rest.replace(new RegExp(`^${key} = .*$`, 'm'), `${key} = ${value}`);
};

test('the repository as committed keeps phone sign-in off', () => {
  assert.deepEqual(checkAuthConfig(repoFiles), []);
});

test('turning phone sign-up on is refused', () => {
  assert.match(
    problemsOf(set('auth.sms', 'enable_signup', 'true')),
    /\[auth\.sms\] enable_signup must be false/,
  );
});

test('confirmations must stay on: with them off Auth marks a phone added to an account as verified without any code', () => {
  assert.match(
    problemsOf(set('auth.sms', 'enable_confirmations', 'false')),
    /enable_confirmations must be true/,
  );
});

test('a missing [auth.sms] table fails closed', () => {
  assert.match(problemsOf('[auth]\nenabled = true\n'), /enable_signup must be false/);
});

test('an SMS provider, a send-SMS hook and fixed test numbers are refused', () => {
  assert.match(problemsOf(`${config}\n[auth.sms.vonage]\nenabled = true\n`), /SMS provider/);
  assert.match(problemsOf(`${config}\n[auth.hook.send_sms]\nenabled = true\n`), /send_sms/);
  const numbers = `${config}\n[auth.sms.test_otp]\n919000000000 = "000000"\n`;
  assert.match(problemsOf(numbers), /test number/);
  assert.doesNotMatch(problemsOf(numbers), /919000000000|000000/);
});

test('a test number written in a form the reader cannot parse is still refused', () => {
  assert.match(problemsOf(`${config}\n[auth.sms]\ntest_otp = { a = "1" }\n`), /test number/);
});

test('a remote block is refused: it could turn phone sign-in back on for a hosted project', () => {
  assert.match(
    problemsOf(`${config}\n[remotes.x.auth.sms]\nenable_signup = true\n`),
    /a \[remotes\.\*\] block/,
  );
});

test('the hosted production settings keep the phone provider off', () => {
  const off = { external_phone_enabled: false, sms_autoconfirm: false };
  assert.deepEqual(phoneSignInProblems(off), []);
  assert.match(phoneSignInProblems({ ...off, sms_autoconfirm: true }).join(), /sms_autoconfirm/);
  assert.match(phoneSignInProblems({ external_phone_enabled: true }).join(), /phone sign-in/);
  assert.match(phoneSignInProblems({}).join(), /phone sign-in/);
  assert.match(phoneSignInProblems({ ...off, sms_test_otp: '1=2' }).join(), /sms_test_otp/);
});

test('the command prints one result line, and exit 1 names the rule', () => {
  const run = (text) => {
    const out = [];
    const io = { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => out.push(s) } };
    return { code: main([], { ...io, ...reading(text) }), text: out.join('') };
  };
  assert.equal(run(config).code, 0);
  assert.match(run(config).text, /phone sign-in is off/);
  const refused = run(set('auth.sms', 'enable_signup', 'true'));
  assert.equal(refused.code, 1);
  assert.match(refused.text, /enable_signup/);
});

// QA-12: the length and life of an email code are held by this check.
test('a shorter email code or a longer life than half an hour is refused', () => {
  assert.match(problemsOf(set('auth.email', 'otp_length', '6')), /otp_length must be at least 8/);
  assert.match(
    problemsOf(set('auth.email', 'otp_expiry', '3600')),
    /otp_expiry must be at most 1800/,
  );
  assert.match(
    problemsOf(config.replace(/^otp_length = .*$/m, '')),
    /otp_length must be at least 8/,
  );
});
