import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCheckinLog, summarise } from './steps/g19-timing.mjs';

const line = (stage, ms, wall) =>
  `1766313000.123  4242  4260 I ReactNativeJS: FLCHECKIN ${stage} ${ms} ${wall}`;

test('a phone log gives one run per scan line, with the milliseconds of each stage', () => {
  const text = [
    line('scan', 0, 1000),
    'noise',
    line('durable', 41, 1041),
    line('drawn', 180, 1180),
    line('scan', 0, 5000),
    line('durable', 55, 5055),
    line('drawn', 210, 5210),
  ].join('\n');
  assert.deepEqual(parseCheckinLog(text), [
    { scan: 0, wall: 1000, durable: 41, drawn: 180 },
    { scan: 0, wall: 5000, durable: 55, drawn: 210 },
  ]);
});

test('a stage with no scan before it, or a line of another tag, is ignored', () => {
  const stray = `1766313000.1 1 2 I SomethingElse: FLCHECKIN scan 0 1`;
  assert.deepEqual(parseCheckinLog([line('drawn', 5, 5), stray].join('\n')), []);
});

test('a run that never drew has no drawn stage, so the runner can see it was cut short', () => {
  const [run] = parseCheckinLog([line('scan', 0, 1), line('durable', 3, 4)].join('\n'));
  assert.equal(run.drawn, undefined);
});

test('the summary uses the nearest rank for p95 and says nothing for no samples', () => {
  const values = Array.from({ length: 30 }, (_, i) => (i + 1) * 10);
  assert.deepEqual(summarise(values), { n: 30, min: 10, p50: 150, p95: 290, max: 300 });
  assert.deepEqual(summarise([]), { n: 0, min: null, p50: null, p95: null, max: null });
});
