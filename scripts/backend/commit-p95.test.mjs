import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TAG,
  classifyDevice,
  parseLog,
  percentile,
  renderEvidence,
  stats,
} from '../perf/commit-p95-lib.mjs';
import { parseArgs } from '../perf/commit-p95.mjs';

const config = {
  sessions: 20,
  commitsPerSession: 10,
  pauseMs: 1100,
  history: {
    exercises: 238,
    foods: 500,
    completedSessions: 120,
    setsPerSession: 18,
    meals: 600,
    bodyEntries: 90,
  },
};
function log({ count = 200, ms = (i) => 10 + (i % 7), durable = count, wrap = (l) => l } = {}) {
  const rows = Array.from({ length: count }, (_, i) => [
    Math.floor(i / 10) + 1,
    (i % 10) + 1,
    ms(i),
  ]);
  const meta = {
    config,
    cacheBytes: { start: 2_000_000, end: 2_400_000 },
    durableCommits: durable,
    startedAt: '2026-12-06T10:00:00.000Z',
    count,
  };
  const lines = [`${TAG} meta ${JSON.stringify(meta)}`];
  for (let i = 0; i < rows.length; i += 20)
    lines.push(`${TAG} samples ${JSON.stringify(rows.slice(i, i + 20))}`);
  lines.push(`${TAG} done`);
  return lines.map(wrap).join('\n');
}
const device = {
  serial: 'emulator-5558',
  manufacturer: 'Google',
  model: 'sdk_gphone64_arm64',
  release: '14',
  sdk: '34',
  abi: 'arm64-v8a',
  qemu: true,
};
const build = {
  packageName: 'com.fitlog.app',
  release: true,
  versionName: '1.0.0',
  apkSha256: 'abc',
};

test('nearest-rank percentiles', () => {
  const v = Array.from({ length: 200 }, (_, i) => i + 1);
  assert.equal(percentile(v, 95), 190);
  assert.equal(percentile(v, 50), 100);
  assert.equal(percentile([5], 99), 5);
  assert.throws(() => percentile([], 95), /No samples/);
});
test('stats count samples and sessions from the raw samples', () => {
  const { samples } = parseLog(log());
  const s = stats(samples);
  assert.equal(s.count, 200);
  assert.equal(s.sessions, 20);
  assert.equal(s.max, 16);
});
test('logcat wrappers and quotes around a message are tolerated', () => {
  const { samples } = parseLog(log({ wrap: (l) => `I ReactNativeJS: '${l}'` }));
  assert.equal(samples.length, 200);
});
test('a partial, inconsistent or failed run is never summarized', () => {
  assert.throws(() => parseLog(log().replace(`${TAG} done`, '')), /did not finish/);
  assert.throws(() => parseLog(log({ durable: 199 })), /199 are in the durable outbox|durable/);
  assert.throws(
    () =>
      parseLog(
        log()
          .split('\n')
          .filter((l) => !l.includes('samples'))
          .join('\n'),
      ),
    /0 were logged|samples/,
  );
  assert.throws(() => parseLog(`${TAG} error "boom"`), /reported an error: "boom"/);
  assert.throws(() => parseLog(''), /one meta line/);
  assert.throws(() => parseLog(log({ ms: () => -1 })), /Malformed/);
});
test('an emulator is never classified as the reference device, whatever the flags say', () => {
  assert.equal(
    classifyDevice({ serial: 'emulator-5558', qemu: true, referenceDevice: 'Pixel 7a' }),
    'emulator',
  );
  assert.equal(
    classifyDevice({ serial: 'R5CT1234', qemu: true, referenceDevice: 'Pixel 7a' }),
    'emulator',
  );
  assert.equal(classifyDevice({ serial: 'R5CT1234', qemu: false }), 'physical-unnamed');
  assert.equal(
    classifyDevice({ serial: 'R5CT1234', qemu: false, referenceDevice: 'Pixel 7a' }),
    'reference',
  );
});
test('an emulator run is labelled indicative and does not decide the box', () => {
  const md = renderEvidence({
    result: parseLog(log()),
    device,
    build,
    kind: 'emulator',
    generatedAt: 'now',
    raw: [],
  });
  assert.match(md, /^# MB-3 durable commit time: Indicative, emulator, not the reference device/);
  assert.match(md, /does not decide Done-when box 4/);
  assert.doesNotMatch(md, /Meets the bar on the reference device/);
  assert.match(md, /\| \*\*p95\*\* \| \*\*16\.0 ms\*\* \|/);
});
test('a reference run states the verdict from the numbers', () => {
  const ok = renderEvidence({
    result: parseLog(log()),
    device: { ...device, qemu: false, serial: 'R5CT' },
    build,
    kind: 'reference',
    referenceDevice: 'Pixel 7a',
    generatedAt: 'now',
    raw: [],
  });
  assert.match(ok, /Meets the bar on the reference device/);
  const slow = renderEvidence({
    result: parseLog(log({ ms: () => 120 })),
    device,
    build,
    kind: 'reference',
    referenceDevice: 'Pixel 7a',
    generatedAt: 'now',
    raw: [],
  });
  assert.match(slow, /Does not meet the bar on the reference device/);
  const few = renderEvidence({
    result: parseLog(log({ count: 100 })),
    device,
    build,
    kind: 'reference',
    referenceDevice: 'Pixel 7a',
    generatedAt: 'now',
    raw: [],
  });
  assert.match(few, /Does not meet the bar on the reference device: sample too small/);
});
test('the device must be named and options are checked', () => {
  assert.throws(() => parseArgs(['--out', 'x.md']), /--serial is required/);
  assert.throws(() => parseArgs(['--serial', 'a']), /--out is required/);
  assert.throws(() => parseArgs(['--serial', 'a', '--out', 'x', '--bogus', '1']), /Unknown option/);
  assert.throws(() => parseArgs(['--serial', 'a', '--out']), /needs a value/);
  assert.throws(
    () => parseArgs(['--serial', 'a; rm -rf /', '--out', 'x']),
    /--serial has characters/,
  );
  assert.throws(
    () => parseArgs(['--serial', 'a', '--out', 'x', '--package', 'com.x; id']),
    /not an Android package name/,
  );
  assert.deepEqual(parseArgs(['--serial', 'a', '--out', 'x', '--timeout-min', '5']), {
    package: 'com.fitlog.app',
    timeoutMin: 5,
    serial: 'a',
    out: 'x',
  });
});
