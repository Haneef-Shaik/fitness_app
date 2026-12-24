import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phoneSignInProblems } from './auth-config.mjs';
import { hostedAuthSettings, renderDryRun, run } from './hosted-auth.mjs';

// How the hosted projects' auth settings are set. The script never calls a hosted project; it prints the request and the steps.
const io = () => {
  const out = [];
  return {
    out,
    stdout: { write: (s) => out.push(s) },
    stderr: { write: (s) => out.push(s) },
  };
};

test('both environments turn the phone provider off and set no SMS or test-number key', () => {
  for (const environment of ['staging', 'production']) {
    const settings = hostedAuthSettings(environment);
    assert.equal(settings.external_phone_enabled, false, environment);
    assert.equal(settings.sms_autoconfirm, false, environment);
    assert.deepEqual(
      Object.keys(settings).filter((key) => /sms|test_otp|twilio/.test(key)),
      ['sms_autoconfirm'],
      environment,
    );
    assert.deepEqual(phoneSignInProblems(settings), []);
  }
});

test('an unknown environment is refused', () => {
  assert.throws(() => hostedAuthSettings('qa'), /unknown environment/);
});

test('both environments keep email unconfirmed-sign-in off and the password rule at 12', () => {
  for (const environment of ['staging', 'production']) {
    const settings = hostedAuthSettings(environment);
    assert.equal(settings.mailer_autoconfirm, false);
    assert.equal(settings.password_min_length, 12);
    // QA-12: eight digits, since Auth caps no attempts per code; half an hour is PRD 5.1's limit for a reset link.
    assert.equal(settings.mailer_otp_length, 8);
    assert.equal(settings.mailer_otp_exp, 1800);
    // Both addresses must confirm a change of email, as locally (double_confirm_changes) and as staging sets it.
    assert.equal(settings.mailer_secure_email_change_enabled, true);
  }
});

test('the printed request says nothing was sent and how to clear old phone settings', () => {
  const text = renderDryRun('staging', hostedAuthSettings('staging'));
  assert.match(text, /nothing was sent/i);
  assert.match(text, /test numbers/i);
});

test('the command line refuses to run without --dry-run', () => {
  const first = io();
  assert.equal(run(['staging'], first), 2);
  assert.match(first.out.join(''), /--dry-run/);
  for (const environment of ['staging', 'production'])
    assert.equal(run([environment, '--dry-run'], io()), 0);
});
