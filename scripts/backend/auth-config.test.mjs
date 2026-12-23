import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { localConfigProblems, parseToml } from './auth-config.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// The reader behind the phone-sign-in guard (OD23-PH). Pure checks: nothing here reaches Docker, Supabase or the network.
const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

test('the TOML reader returns tables, bare and quoted keys, and ignores comments and arrays', () => {
  const doc = parseToml(
    '# c\ntop = 1\n[a.b]\nkey = "v" # tail\n"quoted" = "q#x"\n\'single\' = \'v # not a comment\'\n123 = "9"\narr = [\n  "x = y",\n]\n[[arr2]]\nz = 1\n',
  );
  assert.equal(doc['a.b'].key, 'v');
  assert.equal(doc['a.b'].quoted, 'q#x');
  assert.equal(doc['a.b'].single, 'v # not a comment');
  assert.equal(doc['a.b']['123'], '9');
  assert.equal(doc[''].top, '1');
  assert.equal(doc['a.b']['"x'], undefined);
});

test('the committed config passes, and a test number in any written form fails closed', () => {
  assert.deepEqual(localConfigProblems(config), []);
  const variants = [
    'test_otp.919000000000 = "000000"',
    'test_otp = { 919000000000 = "000000" }',
    '[auth.sms."test_otp"]\n919000000000 = "000000"',
    '[auth.sms . test_otp]\n919000000000 = "000000"',
  ];
  for (const body of variants)
    assert.match(
      localConfigProblems(`${config}\n[auth.sms]\n${body}\n`).join(),
      /test number/,
      body,
    );
});

test('any [remotes.*] block is refused, however it is written: it can change auth for a hosted project', () => {
  const variants = [
    '[remotes.staging.auth.sms]\nenable_confirmations = false',
    '[remotes."staging".auth.sms]\nenable_signup = true',
    '[remotes.staging.auth]\nsms.enable_confirmations = false',
    '[remotes.staging]\nauth.sms.enable_signup = true',
    '[ remotes . staging ]\nproject_id = "x"',
    '["remotes".staging]\nproject_id = "x"',
  ];
  for (const body of variants)
    assert.match(localConfigProblems(`${config}\n${body}\n`).join(), /remotes/, body);
  assert.match(
    localConfigProblems(`remotes.staging.project_id = "x"\n${config}`).join(),
    /remotes/,
  );
});

test('the phone, SMS and hook settings are read only in their plain form, and anything else fails closed', () => {
  const variants = [
    '[auth.sms]\nvonage.enabled = true',
    '[auth.sms]\nvonage = { enabled = true }',
    '[auth]\nhook.send_sms.enabled = true',
    '[auth]\nsms = { enable_signup = true }',
    '[auth]\n"sms".enable_confirmations = false',
    '[auth.sms."vonage"]\nenabled = true',
    '[auth . sms . vonage]\nenabled = true',
    '["auth".sms]\nenable_signup = true',
    '[auth.hook]\nsend_sms = { enabled = true }',
  ];
  for (const body of variants)
    assert.notDeepEqual(localConfigProblems(`${config}\n${body}\n`), [], body);
  assert.notDeepEqual(localConfigProblems(`auth.sms.enable_signup = true\n${config}`), []);
});
