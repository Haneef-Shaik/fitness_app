import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { productionSettingsProblems, testOtps } from './auth-config.mjs';
import {
  MAX_STAGING_DAYS,
  hostedAuthSettings,
  maskNumber,
  parseStagingOtps,
  renderDryRun,
  run,
} from './hosted-auth.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// G13.test: how the hosted projects' auth settings are set. The script never calls a hosted project; it prints the request
// and the steps. The local numbers and code are read from config.toml here, never written in this file.
const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const [local] = testOtps(config);
const NOW = new Date('2026-12-20T00:00:00Z');
const OWN = '919123456781=135790';
const staging = (over = {}) =>
  hostedAuthSettings('staging', {
    otps: parseStagingOtps(OWN),
    expires: '2027-02-15',
    now: NOW,
    localConfig: config,
    ...over,
  });

test('production settings carry no test numbers or code, and keep phone sign-in off until real SMS is approved', () => {
  const settings = hostedAuthSettings('production', {});
  assert.deepEqual(productionSettingsProblems(settings, config), []);
  assert.equal(settings.external_phone_enabled, false);
  for (const key of Object.keys(settings)) assert.doesNotMatch(key, /test_otp/);
  assert.doesNotMatch(JSON.stringify(settings), new RegExp(`${local.number}|${local.code}`));
});

test('production settings refuse a test number, a test code or an expiry date for test codes, wherever they are added', () => {
  const base = hostedAuthSettings('production', {});
  assert.match(
    productionSettingsProblems(
      { ...base, sms_test_otp: `${local.number}=${local.code}` },
      config,
    ).join('\n'),
    /test number/,
  );
  assert.match(
    productionSettingsProblems(
      { ...base, sms_test_otp: '', sms_test_otp_valid_until: '2027-01-01T00:00:00Z' },
      config,
    ).join('\n'),
    /test/,
  );
  assert.match(
    productionSettingsProblems({ ...base, sms_template: `code ${local.code}` }, config).join('\n'),
    /test code/,
  );
  assert.match(
    productionSettingsProblems(
      {
        ...base,
        external_phone_enabled: true,
        sms_twilio_account_sid: 'AC00000000000000000000000000000000',
      },
      config,
    ).join('\n'),
    /placeholder/,
  );
});

test('staging needs an expiry date: missing, past, malformed and too far away are all refused', () => {
  assert.throws(() => staging({ expires: undefined }), /--expires/);
  assert.throws(() => staging({ expires: '2026-12-19' }), /not in the future/);
  assert.throws(() => staging({ expires: 'soon' }), /YYYY-MM-DD/);
  assert.throws(() => staging({ expires: '2027-12-20' }), new RegExp(`${MAX_STAGING_DAYS} days`));
  const ok = staging();
  assert.equal(ok.sms_test_otp_valid_until, '2027-02-15T23:59:59Z');
  assert.equal(ok.sms_test_otp, OWN);
  assert.equal(ok.external_phone_enabled, true);
  assert.equal(ok.sms_max_frequency, 60);
});

test('staging refuses the public local numbers and code, and needs numbers of its own', () => {
  assert.throws(
    () => staging({ otps: parseStagingOtps(`${local.number}=135790`) }),
    /local number/,
  );
  assert.throws(
    () => staging({ otps: parseStagingOtps(`919123456781=${local.code}`) }),
    /local code/,
  );
  assert.throws(() => staging({ otps: parseStagingOtps('') }), /FITLOG_STAGING_TEST_OTP/);
  assert.throws(() => parseStagingOtps('12=34'), /number/);
});

test('the printed request masks every number and hides every code, and says nothing was sent', () => {
  const text = renderDryRun('staging', staging());
  assert.doesNotMatch(text, /135790/);
  assert.doesNotMatch(text, /919123456781/);
  assert.match(text, /91••••••••81/);
  assert.match(text, /nothing was sent/i);
  assert.match(text, /sms_test_otp_valid_until/);
  assert.equal(maskNumber('919123456781'), '91••••••••81');
});

test('the command line refuses to run without --dry-run, and never reads or writes anything outside its own output', () => {
  const out = [];
  const io = {
    stdout: { write: (s) => out.push(s) },
    stderr: { write: (s) => out.push(s) },
    env: { FITLOG_STAGING_TEST_OTP: OWN },
  };
  assert.equal(run(['staging', '--expires', '2027-02-15'], io, NOW), 2);
  assert.match(out.join(''), /--dry-run/);
  out.length = 0;
  assert.equal(run(['staging', '--expires', '2027-02-15', '--dry-run'], io, NOW), 0);
  assert.doesNotMatch(out.join(''), /135790/);
  out.length = 0;
  assert.equal(run(['production', '--dry-run'], io, NOW), 0);
  assert.match(out.join(''), /no test numbers/i);
  out.length = 0;
  assert.equal(run(['staging', '--expires', '2026-01-01', '--dry-run'], io, NOW), 1);
});

test('an impossible calendar date is refused, and the last day inside 90 days is allowed', () => {
  assert.throws(() => staging({ expires: '2027-02-31' }), /real date/);
  assert.throws(() => staging({ expires: '2027-13-01' }), /YYYY-MM-DD|real date/);
  assert.equal(staging({ expires: '2027-03-19' }).sms_test_otp_valid_until, '2027-03-19T23:59:59Z');
  assert.throws(() => staging({ expires: '2027-03-20' }), new RegExp(`${MAX_STAGING_DAYS} days`));
});

test('both environments keep email unconfirmed-sign-in off and the password rule at 12, and staging codes are six digits', () => {
  for (const settings of [hostedAuthSettings('production', {}), staging()]) {
    assert.equal(settings.mailer_autoconfirm, false);
    assert.equal(settings.password_min_length, 12);
    assert.equal(settings.mailer_otp_length, 6);
  }
  assert.throws(() => parseStagingOtps('919123456781=1234'), /six digits/);
  assert.throws(() => parseStagingOtps('919123456781=1234567'), /six digits/);
});
