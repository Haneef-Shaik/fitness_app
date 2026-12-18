import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { testOtps } from './auth-config.mjs';
import { checkAuthConfig, main, repoFiles } from './check-auth-config.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// G13.test: the CI step that refuses a test number or test code in production, or anywhere but supabase/config.toml.
const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const [first] = testOtps(config);
const repo = (extra = {}) => ({
  read: (path) => ({ 'supabase/config.toml': config, ...extra })[path],
  list: () => ['supabase/config.toml', ...Object.keys(extra)],
});

test('the repository as committed passes: numbers only in config.toml, none in the production settings', () => {
  assert.deepEqual(checkAuthConfig(repo()), []);
});

test('a test number or code committed anywhere else fails the check, naming the file and not the value', () => {
  const problems = checkAuthConfig(
    repo({
      'apps/mobile/src/x.ts': `const n = '${first.number}';`,
      'docs/y.md': `code ${first.code}`,
    }),
  );
  assert.equal(problems.length, 2);
  assert.match(problems.join('\n'), /apps\/mobile\/src\/x\.ts/);
  assert.doesNotMatch(problems.join('\n'), new RegExp(`${first.number}|${first.code}`));
});

test('a production configuration file with a test number is refused (negative control: the guard still bites)', () => {
  const out = [];
  const io = { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => out.push(s) } };
  assert.equal(main(['--production', 'supabase/config.toml'], { ...io, ...repo() }), 1);
  assert.match(out.join(''), /test number/);
});

test('a broken local config (a number outside the reserved block) fails the check', () => {
  const bad = config.replace(/^(\[auth\.sms\.test_otp\]\n)/m, `$1919876543210 = "${first.code}"\n`);
  assert.match(
    checkAuthConfig({ read: () => bad, list: () => ['supabase/config.toml'] }).join('\n'),
    /outside the reserved test block/,
  );
});

test('the command reports one result line and a zero exit code when everything holds', () => {
  const out = [];
  const code = main([], {
    stdout: { write: (s) => out.push(s) },
    stderr: { write: (s) => out.push(s) },
    ...repo(),
  });
  assert.equal(code, 0);
  assert.match(out.join(''), /auth config ok: \d+ test numbers, only in supabase\/config\.toml/);
});

test('the real tree as committed passes (the repository check run with the real file reader, not a stub)', () => {
  assert.deepEqual(checkAuthConfig(repoFiles), []);
});

test('a binary file is not read, and --production without a file is a usage error', () => {
  assert.deepEqual(checkAuthConfig(repo({ 'docs/x.png': first.number })), []);
  const out = [];
  assert.equal(
    main(['--production'], {
      stdout: { write: (s) => out.push(s) },
      stderr: { write: (s) => out.push(s) },
      ...repo(),
    }),
    2,
  );
});
