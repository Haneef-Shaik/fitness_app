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

test('a result over its budget, or from fewer than 30 runs, is a problem; one inside both is not', async () => {
  const { budgetProblems, BUDGETS } = await import('./steps/g19-timing.mjs');
  assert.deepEqual(BUDGETS, { checkinMs: 3000, coldCardMs: 3500, minRuns: 30 });
  assert.deepEqual(budgetProblems('checkins', { p95: 2999, n: 30 }), []);
  assert.match(budgetProblems('checkins', { p95: 3000, n: 30 }).join(), /budget is under 3000/);
  assert.deepEqual(budgetProblems('coldCards', { p95: 3499, n: 40 }), []);
  assert.match(budgetProblems('coldCards', { p95: 4410, n: 30 }).join(), /4410 ms.*under 3500/);
  assert.match(budgetProblems('coldCards', { p95: 1000, n: 29 }).join(), /only 29/);
  assert.match(budgetProblems('checkins', { p95: null, n: 0 }).join(), /no samples/);
});

// Attempt 2: the reference is the card kept on the phone, and each start's stages are kept as they were logged.
const launch = (at) =>
  `${at}  1000  2000 I ActivityTaskManager: START u0 {act=android.intent.action.VIEW cmp=com.fitlog.app.journeys/com.fitlog.app.MainActivity} from uid 2000`;
const mark = (at, stage, wall) => `${at}  4242  4260 I ReactNativeJS: FLTRACE ${stage} 5 ${wall}`;

test('the newest start after the last one read is given with its stages and only its own lines', async () => {
  const { startTrace } = await import('./steps/g19-timing.mjs');
  const text = [
    launch('100.000'),
    mark('101.000', 'gym-card-cached', 101000),
    launch('200.000'),
    '200.500  1  1 I ActivityTaskManager: START u0 {cmp=com.other.app/.Main}',
    '200.600  4242  4260 I ReactNativeJS: something a screen said',
    mark('201.000', 'navigator-mount', 201500),
    mark('202.000', 'gym-card-cached', 202700),
  ].join('\n');
  const found = startTrace(text, 100_000);
  assert.equal(found.startedAt, 200_000);
  assert.deepEqual(found.stages, { 'navigator-mount': 1500, 'gym-card-cached': 2700 });
  assert.equal(found.lines.length, 3);
  assert.doesNotMatch(found.lines.join('\n'), /com\.other|something a screen said/);
  assert.equal(startTrace(text, 200_000), null);
  assert.equal(startTrace('', 0), null);
});

test('the Check in band takes the button and what is under it, not the line above it', async () => {
  const { checkInBand } = await import('./steps/g19-timing.mjs');
  assert.deepEqual(checkInBand(1200, 2400), { top: 1110 / 2400, bottom: 1400 / 2400 });
  assert.deepEqual(checkInBand(40, 2400), { top: 0, bottom: 240 / 2400 });
  assert.deepEqual(checkInBand(2350, 2400), { top: 2260 / 2400, bottom: 1 });
});

test('a frame is named by the reference it matches, the kept card first', async () => {
  const { frameOf } = await import('./steps/g19-timing.mjs');
  const yes = () => ({ matches: true });
  const no = () => ({ matches: false });
  assert.equal(frameOf({ cached: yes, live: yes }, 'png'), 'cached');
  assert.equal(frameOf({ cached: no, live: yes }, 'png'), 'live');
  assert.equal(frameOf({ cached: null, live: yes }, 'png'), 'live');
  assert.equal(frameOf({ cached: yes, live: no }, 'png'), 'cached');
  assert.equal(frameOf({ cached: no, live: no }, 'png'), null);
});
