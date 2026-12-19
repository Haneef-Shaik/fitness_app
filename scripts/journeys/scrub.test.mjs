import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { APP_ID } from './config.mjs';
import { checkApk, sha256 } from './apk-check.mjs';
import { scrubDirectory, scrubMarks, testPhoneEnv, testSecrets } from './scrub.mjs';

function folder(run) {
  const dir = mkdtempSync(join(tmpdir(), 'qa11-scrub-'));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('Maestro output loses the password, email and device id; a phone run loses its logcat', () =>
  folder((dir) => {
    mkdirSync(join(dir, 'flow/logs'), { recursive: true });
    writeFileSync(
      join(dir, 'flow/commands.json'),
      '{"text":"Secret123Aa1","udid":"f00dcafe","e":"a@b.invalid"}',
    );
    writeFileSync(join(dir, 'flow/logs/maestro.log'), 'typed Secret123Aa1 on f00dcafe');
    writeFileSync(join(dir, 'flow/logs/device-logcat.txt'), 'other apps');
    writeFileSync(join(dir, 'flow/shot.png'), 'Secret123Aa1');
    const secrets = { Secret123Aa1: '<password>', f00dcafe: '<device>', 'a@b.invalid': '<email>' };
    const result = scrubDirectory(dir, secrets, { dropLogcat: true });
    assert.deepEqual(result, { changed: 2, removed: 1 });
    const json = readFileSync(join(dir, 'flow/commands.json'), 'utf8');
    assert.equal(json, '{"text":"<password>","udid":"<device>","e":"<email>"}');
    assert.equal(
      readFileSync(join(dir, 'flow/logs/maestro.log'), 'utf8'),
      'typed <password> on <device>',
    );
    assert.equal(existsSync(join(dir, 'flow/logs/device-logcat.txt')), false);
    assert.equal(
      readFileSync(join(dir, 'flow/shot.png'), 'utf8'),
      'Secret123Aa1',
      'images untouched',
    );
  }));

test('an emulator run keeps its logcat, still scrubbed, and an empty secret changes nothing', () =>
  folder((dir) => {
    writeFileSync(join(dir, 'device-logcat.txt'), 'pw Secret123Aa1');
    assert.deepEqual(scrubDirectory(dir, { Secret123Aa1: '<password>', '': 'x' }), {
      changed: 1,
      removed: 0,
    });
    assert.equal(readFileSync(join(dir, 'device-logcat.txt'), 'utf8'), 'pw <password>');
  }));

test('only the unchanged journey build with its record is accepted for --apk', () =>
  folder((dir) => {
    const apk = join(dir, 'x.apk');
    writeFileSync(apk, 'apk bytes');
    const journeyPackage = () => APP_ID;
    assert.throws(
      () => checkApk(join(dir, 'missing.apk'), { readPackage: journeyPackage }),
      /does not exist/,
    );
    assert.throws(
      () => checkApk(apk, { readPackage: journeyPackage }),
      /has no .*\.json from build-apk/,
    );
    const meta = { applicationId: APP_ID, sha256: sha256(apk), apk: '/somewhere/else.apk' };
    writeFileSync(`${apk}.json`, JSON.stringify(meta));
    assert.equal(
      checkApk(apk, { readPackage: journeyPackage }).apk,
      apk,
      'the file passed, not the recorded path',
    );
    assert.throws(
      () => checkApk(apk, { readPackage: () => 'com.fitlog.app' }),
      /holds the package com\.fitlog\.app/,
    );
    writeFileSync(`${apk}.json`, JSON.stringify({ ...meta, applicationId: 'com.fitlog.app' }));
    assert.throws(() => checkApk(apk, { readPackage: journeyPackage }), /not the journey build/);
    writeFileSync(`${apk}.json`, JSON.stringify(meta));
    writeFileSync(apk, 'other bytes');
    assert.throws(
      () => checkApk(apk, { readPackage: journeyPackage }),
      /not the file its \.json describes/,
    );
  }));

// A made-up test number and code (not the repository's): the unit tests must never hold the real ones.
const CONFIG = ['[auth.sms.test_otp]', '919990000007 = "246801"', '919990000008 = "246801"'].join(
  '\n',
);

test('the first test number in the config becomes the national number the flows type, never a file value', () => {
  assert.deepEqual(testPhoneEnv(CONFIG), {
    TEST_PHONE: '9990000007',
    TEST_PHONE_GROUPED: '999 000 0007',
  });
  assert.deepEqual(testPhoneEnv('[auth]\nenabled = true'), {});
});

test('the test number (every written form) and the test code are scrubbed from results', () =>
  folder((dir) => {
    const secrets = testSecrets(CONFIG);
    writeFileSync(
      join(dir, 'commands.json'),
      '{"a":"9990000007","b":"+91 999 000 0007","c":"919990000007","d":"999 000 0007","e":"246801"}',
    );
    assert.deepEqual(scrubDirectory(dir, secrets), { changed: 1, removed: 0 });
    const text = readFileSync(join(dir, 'commands.json'), 'utf8');
    assert.doesNotMatch(text, /9990000007|999 000 0007|246801/);
    assert.match(text, /<test-phone>/);
    assert.match(text, /<test-code>/);
  }));

test('flow variables named for a phone, code or one-time code are credentials too', () => {
  assert.deepEqual(
    scrubMarks({ TEST_PHONE: '9990000007', TEST_CODE: '246801', OLD_DATE: '4 Nov 2026' }),
    { 9990000007: '<test_phone>', 246801: '<test_code>' },
  );
});
