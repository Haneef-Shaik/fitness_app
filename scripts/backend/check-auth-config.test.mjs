import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

test('--production reads an absolute path as given, a clean file passes and a file with a number is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'g13-prod-'));
  try {
    const clean = join(dir, 'clean.toml');
    const dirty = join(dir, 'dirty.toml');
    writeFileSync(clean, '[auth]\nsite_url = "https://example.invalid"\n');
    writeFileSync(dirty, config);
    const run = (file) => {
      const out = [];
      const io = { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => out.push(s) } };
      return { code: main(['--production', file], io), text: out.join('') };
    };
    assert.equal(run(clean).code, 0);
    const refused = run(dirty);
    assert.equal(refused.code, 1);
    assert.match(refused.text, /test number/);
    assert.doesNotMatch(refused.text, new RegExp(`${first.number}|${first.code}`));
    const missing = run(join(dir, 'none.toml'));
    assert.equal(missing.code, 2);
    assert.match(missing.text, /cannot read/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the allow-list is supabase/config.toml and nothing else: its neighbours and look-alikes are scanned', () => {
  const holder = `n=+${first.number}`;
  const files = {
    'supabase/config.toml': holder,
    'supabase/seed.sql': holder,
    'supabase/templates/x.html': holder,
    'supabase/config.toml.bak': holder,
    'apps/supabase/config.toml': holder,
  };
  const flagged = checkAuthConfig({
    read: (path) => (path === 'supabase/config.toml' ? config : files[path]),
    list: () => Object.keys(files),
  }).join('\n');
  for (const path of Object.keys(files).slice(1))
    assert.ok(flagged.includes(path), `${path} is flagged`);
  assert.ok(
    !flagged.split('\n').some((line) => line.trim().startsWith('supabase/config.toml holds')),
  );
});

test('M8: the negative control fires when the production guard would accept config.toml', () => {
  // A config with no test numbers and no placeholder provider is one the production guard accepts, so the control must say it is dead.
  const clean = config
    .replace(/^\[auth\.sms\.test_otp\][\s\S]*?(?=^\[)/m, '')
    .replace(/(\[auth\.sms\.twilio\]\s*\nenabled = )true/, '$1false');
  const problems = checkAuthConfig({ read: () => clean, list: () => ['supabase/config.toml'] });
  assert.ok(
    problems.some((line) => /production guard did not refuse supabase\/config\.toml/.test(line)),
    problems.join('\n'),
  );
  // and with the real config the control is satisfied
  assert.ok(!checkAuthConfig(repo()).some((line) => /did not refuse/.test(line)));
});
