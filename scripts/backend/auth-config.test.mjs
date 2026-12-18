import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  TEST_NUMBER_BLOCK,
  leakProblems,
  localConfigProblems,
  parseToml,
  productionConfigProblems,
  testOtps,
} from './auth-config.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// G13.test (D24): the fixed test numbers and codes live only in supabase/config.toml, and never reach production.
// Pure checks: nothing here reaches Docker, Supabase or the network. The numbers and the code are read from config.toml,
// never written in this file, so this file is not itself a second place they live.
const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const withoutTestOtp = config.replace(/^\[auth\.sms\.test_otp\][\s\S]*?(?=^\[)/m, '');
const [first] = testOtps(config);
const asRemote = (name, body) => `${config}\n[remotes.${name}.auth.sms.test_otp]\n${body}\n`;

test('the TOML reader returns tables, bare and quoted keys, and ignores comments and arrays', () => {
  const doc = parseToml(
    '# c\ntop = 1\n[a.b]\nkey = "v" # tail\n"quoted" = "q#x"\n123 = "9"\narr = [\n  "x = y",\n]\n[[arr2]]\nz = 1\n',
  );
  assert.equal(doc['a.b'].key, 'v');
  assert.equal(doc['a.b'].quoted, 'q#x');
  assert.equal(doc['a.b']['123'], '9');
  assert.equal(doc[''].top, '1');
  assert.equal(doc['a.b']['"x'], undefined);
});

test('config.toml carries fixed test numbers in the reserved block, each with a six-digit code, and passes the local check', () => {
  const entries = testOtps(config);
  assert.ok(entries.length >= 6, 'the sign-in suite needs several test numbers');
  for (const { number, code } of entries) {
    assert.match(number, TEST_NUMBER_BLOCK);
    assert.match(code, /^\d{6}$/);
  }
  assert.deepEqual(localConfigProblems(config), []);
});

test('the local check refuses a number outside the reserved block and a code that is not six digits', () => {
  const real = config.replace(
    /^\[auth\.sms\.test_otp\]\n/m,
    `[auth.sms.test_otp]\n919876543210 = "${first.code}"\n`,
  );
  assert.match(
    localConfigProblems(real).join('\n'),
    /919876543210.*outside the reserved test block/,
  );
  const short = config.replace(/^(\[auth\.sms\.test_otp\]\n\d+ = )"\d+"/m, '$1"12"');
  assert.match(localConfigProblems(short).join('\n'), /six digits/);
  assert.match(localConfigProblems(withoutTestOtp).join('\n'), /no test numbers/);
});

test('the local check requires phone sign-up with confirmation and a 60-second resend wait', () => {
  assert.match(
    localConfigProblems(config.replace(/^max_frequency = "60s"$/m, 'max_frequency = "5s"')).join(
      '\n',
    ),
    /60s/,
  );
  assert.match(
    localConfigProblems(
      config.replace(
        /^(\[auth\.sms\]\n(?:#.*\n)*)enable_signup = true/m,
        '$1enable_signup = false',
      ),
    ).join('\n'),
    /enable_signup/,
  );
});

test('as a production configuration, config.toml is refused: its test numbers would reach production', () => {
  const problems = productionConfigProblems(config);
  assert.ok(problems.length > 0);
  assert.match(problems.join('\n'), /test number/);
  assert.match(problems.join('\n'), /placeholder/);
});

test('a production configuration without test numbers or the placeholder provider is accepted', () => {
  const clean = withoutTestOtp.replace(
    /^\[auth\.sms\.twilio\]\nenabled = true/m,
    '[auth.sms.twilio]\nenabled = false',
  );
  assert.deepEqual(productionConfigProblems(clean), []);
});

test('a test number or test OTP under any remote override is refused, and so is any remote beside test numbers', () => {
  const clean = withoutTestOtp.replace(
    /^\[auth\.sms\.twilio\]\nenabled = true/m,
    '[auth.sms.twilio]\nenabled = false',
  );
  const leaked = `${clean}\n[remotes.production.auth.sms.test_otp]\n${first.number} = "000000"\n`;
  assert.match(productionConfigProblems(leaked).join('\n'), /remotes\.production/);
  const inherits = `${config}\n[remotes.production]\nproject_id = "abcdefghijklmnopqrst"\n`;
  assert.match(productionConfigProblems(inherits).join('\n'), /inherit/);
  assert.match(
    localConfigProblems(asRemote('staging', `${first.number} = "${first.code}"`)).join('\n'),
    /remotes/,
  );
});

test('leakProblems names every file outside the allow-list that holds a test number (any formatting) or the test code', () => {
  const national = first.number.slice(2);
  const files = {
    'apps/mobile/a.ts': `const n = '+${first.number}'`,
    'docs/b.md': `call ${national} now`,
    'scripts/c.mjs': `const code = '${first.code}'`,
    'docs/ok.md': 'nothing here',
    'supabase/config.toml': config,
  };
  const problems = leakProblems(files, config);
  assert.equal(problems.length, 3);
  assert.match(problems.join('\n'), /apps\/mobile\/a\.ts/);
  assert.match(problems.join('\n'), /docs\/b\.md/);
  assert.match(problems.join('\n'), /scripts\/c\.mjs/);
  assert.doesNotMatch(problems.join('\n'), /supabase\/config\.toml/);
  assert.doesNotMatch(
    problems.join('\n'),
    new RegExp(first.code),
    'a problem line must not repeat the code',
  );
  assert.doesNotMatch(
    problems.join('\n'),
    new RegExp(first.number),
    'a problem line must not repeat the number',
  );
});

test('leakProblems does not flag a longer digit run that merely contains the code', () => {
  assert.deepEqual(leakProblems({ 'x.txt': `id 1${first.code}7` }, config), []);
});

test('test_otp in any form the reader cannot parse fails closed, in the local and the production check', () => {
  const key = `${first.number}`;
  const variants = {
    'a dotted key': `${withoutTestOtp}\n[auth.sms]\ntest_otp.${key} = "${first.code}"\n`,
    'an inline table': `${withoutTestOtp}\n[auth.sms]\ntest_otp = { ${key} = "${first.code}" }\n`,
    'a quoted header': `${withoutTestOtp}\n[auth.sms."test_otp"]\n${key} = "${first.code}"\n`,
    'a spaced header': `${withoutTestOtp}\n[auth.sms . test_otp]\n${key} = "${first.code}"\n`,
  };
  for (const [name, text] of Object.entries(variants)) {
    assert.match(productionConfigProblems(text).join('\n'), /cannot read/, `production: ${name}`);
    assert.match(localConfigProblems(text).join('\n'), /cannot read/, `local: ${name}`);
  }
});

test('single-quoted keys and values are read, and the placeholder under a remote override is seen', () => {
  const doc = parseToml("[a]\n'k' = 'v # not a comment'\n");
  assert.equal(doc.a.k, 'v # not a comment');
  const single = `${withoutTestOtp}\n[auth.sms.test_otp]\n'${first.number}' = '${first.code}'\n`;
  assert.equal(testOtps(single).length, 1);
  const remote = `${withoutTestOtp.replace(/^\[auth\.sms\.twilio\]\nenabled = true/m, '[auth.sms.twilio]\nenabled = false')}\n[remotes.production.auth.sms.twilio]\nenabled = true\naccount_sid = "AC00000000000000000000000000000000"\n`;
  assert.match(productionConfigProblems(remote).join('\n'), /placeholder/);
});

test('a number or code split by spaces is not claimed to be found, but a bare run of digits is, at its boundaries', () => {
  const [{ number, code }] = testOtps(config);
  assert.equal(leakProblems({ 'a.txt': `7${number.slice(2)}3` }, config).length, 0);
  assert.equal(leakProblems({ 'a.txt': `${number}0` }, config).length, 0);
  assert.equal(leakProblems({ 'a.txt': `${code}0` }, config).length, 0);
});

test('the local check refuses a longer number in the block, and a config that turns confirmation or the provider off', () => {
  const long = config.replace(
    /^\[auth\.sms\.test_otp\]\n/m,
    (head) => `${head}9155501000012 = "${first.code}"\n`,
  );
  assert.match(localConfigProblems(long).join('\n'), /outside the reserved test block/);
  assert.match(
    localConfigProblems(
      config.replace(
        /^(\[auth\.sms\]\n(?:#.*\n)*enable_signup = true\n(?:#.*\n)*)enable_confirmations = true/m,
        '$1enable_confirmations = false',
      ),
    ).join('\n'),
    /enable_confirmations/,
  );
  assert.match(
    localConfigProblems(
      config.replace(
        /^\[auth\.sms\.twilio\]\nenabled = true/m,
        '[auth.sms.twilio]\nenabled = false',
      ),
    ).join('\n'),
    /twilio/,
  );
});
