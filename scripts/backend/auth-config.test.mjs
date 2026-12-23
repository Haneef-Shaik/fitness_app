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
