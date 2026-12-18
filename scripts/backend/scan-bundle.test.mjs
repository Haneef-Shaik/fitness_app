import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { testOtps } from './auth-config.mjs';
import { REPO_ROOT } from './local-stack.mjs';
import { main, scanBuffer, scanDirectory } from './scan-bundle.mjs';

// G13.test box 4: a scan of a built bundle (an export directory, or an APK's contents) for a test number or test code. The
// values come from config.toml, never from this file. Positive controls: a bundle that holds one must fail.
const config = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const [first] = testOtps(config);
const national = first.number.slice(2);
const utf16 = (text) => Buffer.from(text, 'utf16le');

function bundle(files) {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-scan-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

test('a clean bundle passes, whatever digits it holds that are not a test number or code', () => {
  const dir = bundle({
    'a.hbc': Buffer.from('digits 9876543210 and 1482913 and 4829130'),
    'b/c.js': 'x = 123456;',
  });
  try {
    assert.deepEqual(scanDirectory(dir, config).problems, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const [name, content] of [
  ['the number with its country code', `x"${first.number}"y`],
  ['the number with a plus', `+${first.number}`],
  ['the national number', ` ${national} `],
  ['the code', `code=${first.code};`],
  [
    'the number as UTF-16 (Hermes strings)',
    Buffer.concat([Buffer.from([0, 1]), utf16(first.number), Buffer.from([0])]),
  ],
  ['the code as UTF-16', Buffer.concat([Buffer.from([7]), utf16(first.code), Buffer.from([0, 0])])],
]) {
  test(`positive control: a bundle holding ${name} fails and names the file, not the value`, () => {
    const dir = bundle({ 'deep/index.android.bundle': content });
    try {
      const { problems } = scanDirectory(dir, config);
      assert.equal(problems.length, 1, problems.join('\n'));
      assert.match(problems[0], /deep\/index\.android\.bundle/);
      assert.doesNotMatch(problems[0], new RegExp(`${first.code}|${national}`));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('scanBuffer reports each kind once per buffer', () => {
  const buffer = Buffer.from(`${first.number} ${first.number} ${first.code} ${first.code}`);
  assert.deepEqual(scanBuffer(buffer, config).sort(), ['test code', 'test number']);
});

test('the command prints one result line and exits 0 for a clean directory, 1 for a dirty one, 2 without an argument', () => {
  const out = [];
  const io = { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => out.push(s) } };
  const clean = bundle({ 'a.js': 'nothing' });
  const dirty = bundle({ 'a.js': first.code });
  try {
    assert.equal(main([clean], io), 0);
    assert.match(out.join(''), /bundle scan ok: 1 file/);
    out.length = 0;
    assert.equal(main([dirty], io), 1);
    assert.match(out.join(''), /holds the test code/);
    assert.doesNotMatch(out.join(''), new RegExp(first.code));
    assert.equal(main([], io), 2);
  } finally {
    rmSync(clean, { recursive: true, force: true });
    rmSync(dirty, { recursive: true, force: true });
  }
});

test('a scan that would prove nothing is refused: an empty directory, a missing path, a config with no numbers', () => {
  const out = [];
  const io = { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => out.push(s) } };
  const empty = bundle({});
  try {
    assert.equal(main([empty], io), 2);
    assert.match(out.join(''), /holds no files/);
    assert.equal(main([join(empty, 'missing')], io), 2);
    assert.match(out.join(''), /not a directory/);
    const clean = bundle({ 'a.js': 'x' });
    try {
      assert.equal(main([clean], { ...io, config: '[auth.sms]\nenable_signup = true\n' }), 2);
      assert.match(out.join(''), /lists no test numbers/);
    } finally {
      rmSync(clean, { recursive: true, force: true });
    }
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
