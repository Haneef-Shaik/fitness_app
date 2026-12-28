import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parsePrepareArgs, prepare } from './ci/prepare.mjs';

const fakes = ({ failBuild = false } = {}) => {
  const calls = [];
  const deps = {
    stack: {
      create: (dir) => calls.push(['create', dir]),
      start: (dir) => calls.push(['start', dir]),
      keys: () => ({ publishableKey: 'the-publishable-key', secretKey: 'the-secret-key' }),
    },
    build: (options) => {
      calls.push(['build', options]);
      if (failBuild) throw new Error('gradlew failed');
      return { apk: `${options.out}/app.apk`, bytes: 5, sha256: 'abc' };
    },
    stopGradle: () => calls.push(['stopGradle']),
  };
  return { calls, deps };
};
const args = ['--out', 'apk', '--stack-dir', 'replay', '--abi', 'x86_64'];

test('starts the replay, builds with its publishable key, then stops Gradle so its memory is free', () => {
  const { calls, deps } = fakes();
  const line = prepare(parsePrepareArgs(args), deps);
  assert.deepEqual(calls, [
    ['create', 'replay'],
    ['start', 'replay'],
    ['build', { out: 'apk', publishableKey: 'the-publishable-key', abi: 'x86_64' }],
    ['stopGradle'],
  ]);
  assert.match(line, /apk\/app\.apk/);
  assert.doesNotMatch(line, /secret-key|publishable-key/, 'no key is printed');
});

test('a failed build fails the step', () => {
  assert.throws(
    () => prepare(parsePrepareArgs(args), fakes({ failBuild: true }).deps),
    /gradlew failed/,
  );
});

test('every option is required, and an unknown one is refused', () => {
  for (const at of [0, 2, 4])
    assert.throws(() => parsePrepareArgs(args.toSpliced(at, 2)), /is required/);
  assert.throws(() => parsePrepareArgs([...args, '--extra']), /Unknown option/);
});

test('the workflow builds before the emulator starts, and the emulator step uses that build', () => {
  const text = readFileSync(
    new URL('../../.github/workflows/journeys.yml', import.meta.url),
    'utf8',
  );
  const build = text.indexOf('node scripts/journeys/ci/prepare.mjs --out artifacts/journeys-apk');
  const emulator = text.indexOf('uses: reactivecircus/android-emulator-runner@');
  assert.ok(build > 0 && build < emulator, 'the build step comes first');
  const script = text.match(/^ {10}script: (.*)$/m)?.[1] ?? '';
  assert.match(script, /--apk artifacts\/journeys-apk\/fitlog-journeys-x86_64\.apk/);
  assert.match(script, /--stack-dir artifacts\/journeys-stack/);
  assert.doesNotMatch(script, /--build/);
});
