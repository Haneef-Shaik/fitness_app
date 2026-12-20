import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { base64Fragments, jwtRole, main, scanBuffer, scanDirectory } from './scan-privileged.mjs';

// PL-2 box 3: a scan of a built bundle (an export directory, or an APK's contents) finds no service-role or secret key.
// Every key here is made up for the test: a three-part token whose payload says what the role is. Positive controls: a
// bundle that holds one must fail, in every form the scan claims to see.
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = (role) =>
  `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ iss: 'supabase', ref: 'abcdefghijklmnopqrst', role, iat: 1, exp: 2 })}.${'s'.repeat(43)}`;
const SERVICE = token('service_role');
const ANON = token('anon');
const SECRET = `sb_secret_${'A1b2C3d4'.repeat(2)}A1b2C3_${'Zy9Xw8Vu'}`;
const PUBLISHABLE = `sb_publishable_${'A1b2C3d4'.repeat(4)}`;
const utf16 = (text) => Buffer.from(text, 'utf16le');
const kindsOf = (content, known) => scanBuffer(Buffer.from(content), { known });

function bundle(files) {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-priv-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

test('the bare sb_secret_ prefix passes: supabase-js holds it in its own refusal of a secret key, so it is in every bundle', () => {
  assert.deepEqual(
    kindsOf('if (key.startsWith("sb_secret_")) throw new Error("Forbidden use of secret API key")'),
    [],
  );
  assert.deepEqual(kindsOf('sb_secret_short'), []);
  // Hermes writes its string table with no separators, so the prefix is followed by whatever string comes next.
  assert.deepEqual(
    kindsOf('listWorkspacesb_secret__unsafe_action__addDisposableResourceSavingVieweekdaysLonget'),
    [],
  );
  assert.deepEqual(kindsOf(`sb_secret_${'a'.repeat(22)}`), []);
  assert.deepEqual(kindsOf(`sb_secret_${'a'.repeat(22)}_${'b'.repeat(8)}`), ['secret key']);
});

test('jwtRole reads the role from the payload and nothing else', () => {
  assert.equal(jwtRole(SERVICE), 'service_role');
  assert.equal(jwtRole(ANON), 'anon');
  assert.equal(jwtRole('eyJhbGciOiJIUzI1NiJ9.not-json.sig'), null);
  assert.equal(jwtRole('plain text'), null);
});

test('a clean bundle passes: a publishable key, an anon token and ordinary text are allowed', () => {
  assert.deepEqual(
    kindsOf(`url="https://x.supabase.co" key="${PUBLISHABLE}" legacy="${ANON}"`),
    [],
  );
  assert.deepEqual(kindsOf('role: service_role is a word in a comment'), []);
});

for (const [name, content, kind] of [
  ['a service-role token', `k="${SERVICE}"`, 'service-role token'],
  [
    'a service-role token as UTF-16 (Hermes strings)',
    Buffer.concat([Buffer.from([1]), utf16(SERVICE)]),
    'service-role token',
  ],
  ['a secret key (sb_secret_ prefix)', `k="${SECRET}"`, 'secret key'],
  ['a secret key as UTF-16', Buffer.concat([Buffer.from([0]), utf16(SECRET)]), 'secret key'],
]) {
  test(`positive control: ${name} is caught`, () => {
    assert.deepEqual(scanBuffer(Buffer.from(content), {}), [kind]);
  });
}

test('positive control: a service-role token whose payload is spaced differently is caught by decoding it', () => {
  const spaced = `${b64url({ alg: 'HS256' })}.${Buffer.from(JSON.stringify({ iss: 'supabase', role: 'service_role' }, null, 2)).toString('base64url')}.${'s'.repeat(43)}`;
  assert.equal(jwtRole(spaced), 'service_role');
  assert.deepEqual(kindsOf(`k="${spaced}"`), ['service-role token']);
});

test('positive control: the service-role claim is caught even when the token is cut up (payload fragment, all three base64 alignments)', () => {
  const claim = '"role":"service_role"';
  for (const shift of [0, 1, 2]) {
    const payload = Buffer.from(`${'x'.repeat(shift)}${claim}`).toString('base64url');
    assert.deepEqual(kindsOf(`blob:${payload}:`), ['service-role token'], `shift ${shift}`);
    const padded = Buffer.from(`${'x'.repeat(shift)}${claim}`).toString('base64');
    assert.deepEqual(kindsOf(`blob:${padded}:`), ['service-role token'], `padded shift ${shift}`);
  }
});

test('base64Fragments covers three alignments of the needle in both alphabets', () => {
  const fragments = base64Fragments('"role":"service_role"');
  assert.equal(fragments.length >= 3, true);
  for (const fragment of fragments)
    assert.ok(fragment.length >= 12, 'long enough not to match by chance');
});

test('positive control: a known operator value is caught by value and never printed', () => {
  const known = ['correct-horse-battery-staple-9'];
  assert.deepEqual(kindsOf('pw=correct-horse-battery-staple-9;', known), ['known operator secret']);
  assert.deepEqual(scanBuffer(utf16('x correct-horse-battery-staple-9 y'), { known }), [
    'known operator secret',
  ]);
  assert.deepEqual(kindsOf('pw=correct-horse-battery-staple-8;', known), []);
});

test('a known value too short to be a secret is refused, not scanned for', () => {
  assert.throws(() => scanBuffer(Buffer.from('abc'), { known: ['abc'] }), /too short/);
});

test('scanDirectory names the file and the kind, never the value', () => {
  const dir = bundle({ 'deep/index.android.bundle': `x="${SERVICE}"`, 'ok.js': 'fine' });
  try {
    const { problems, files } = scanDirectory(dir, {});
    assert.equal(files, 2);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /deep\/index\.android\.bundle holds a service-role token/);
    assert.doesNotMatch(problems[0], new RegExp(SERVICE.slice(20, 40)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function run(argv, io = {}) {
  let out = '';
  let err = '';
  const code = main(argv, {
    stdout: { write: (t) => (out += t) },
    stderr: { write: (t) => (err += t) },
    env: {},
    ...io,
  });
  return { code, out, err };
}

test('main: clean exports exit 0, a planted key exits 1, and a scan that could prove nothing exits 2', () => {
  const clean = bundle({ 'a.js': 'ok' });
  const dirty = bundle({ 'a.js': `ok ${SECRET}` });
  const empty = mkdtempSync(join(tmpdir(), 'fitlog-priv-empty-'));
  try {
    const ok = run([clean]);
    assert.equal(ok.code, 0);
    assert.match(ok.out, /privileged-key scan ok: 1 file/);
    const bad = run([dirty]);
    assert.equal(bad.code, 1);
    assert.match(bad.err, /a\.js holds a secret key/);
    assert.equal(run([empty]).code, 2);
    assert.equal(run([]).code, 2);
    assert.equal(run([join(clean, 'missing')]).code, 2);
  } finally {
    for (const dir of [clean, dirty, empty]) rmSync(dir, { recursive: true, force: true });
  }
});

test('main: --known-env names environment variables, a missing one is refused, a present one is matched and not printed', () => {
  const dirty = bundle({ 'a.js': 'x=correct-horse-battery-staple-9' });
  try {
    const missing = run([dirty, '--known-env', 'STAGING_SECRET'], { env: {} });
    assert.equal(missing.code, 2);
    assert.match(missing.err, /STAGING_SECRET is not set/);
    const hit = run([dirty, '--known-env', 'STAGING_SECRET'], {
      env: { STAGING_SECRET: 'correct-horse-battery-staple-9' },
    });
    assert.equal(hit.code, 1);
    assert.match(hit.err, /known operator secret/);
    assert.doesNotMatch(hit.err + hit.out, /correct-horse/);
  } finally {
    rmSync(dirty, { recursive: true, force: true });
  }
});
