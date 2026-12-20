import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as coldStart from './cold-start.mjs';
import { measureColdStarts, parseTotalTime, percentile } from './cold-start.mjs';

test('TotalTime is read from am start -W output, and a failed start has none', () => {
  assert.equal(parseTotalTime('Status: ok\nTotalTime: 812\nWaitTime: 820\nComplete'), 812);
  assert.equal(parseTotalTime('Error type 3\nError: Activity class does not exist'), null);
});

test('percentiles are nearest rank: p95 of 30 samples is the 29th, of 20 the 19th', () => {
  const thirty = Array.from({ length: 30 }, (_, i) => i + 1);
  assert.equal(percentile(thirty, 95), 29);
  assert.equal(percentile(thirty, 50), 15);
  assert.equal(percentile(thirty.slice(0, 20), 95), 19);
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([7], 95), 7);
});

test('the old size test and the view-tree default are gone: a splash passes both (QA-3.rest finding)', () => {
  assert.equal(coldStart.DRAWN_MIN_BYTES, undefined);
  assert.equal(coldStart.actionable, undefined);
});

test('a probe is required: there is no default that a splash could pass', async () => {
  await assert.rejects(
    measureColdStarts({ runs: 1, start: () => 'TotalTime: 1' }),
    /needs a probe/,
  );
});

test('each run starts the app, polls the probe until the screen is drawn, and reports both figures', async () => {
  let clock = 0;
  let run = 0;
  const result = await measureColdStarts({
    runs: 3,
    now: () => clock,
    start: () => {
      run += 1;
      clock += 100;
      return `TotalTime: ${700 + run * 10}`;
    },
    probe: () => {
      clock += 1000;
      return clock % 3000 < 1000;
    },
  });
  assert.deepEqual(
    result.samples.map((s) => s.totalTimeMs),
    [710, 720, 730],
  );
  assert.equal(result.samples.length, 3);
  assert.equal(result.failures, 0);
  assert.equal(result.totalTime.p95, 730);
  assert.ok(result.drawn.p95 >= 1000);
});

test('a run that never draws the screen, or never starts, is a failure and not a fast sample', async () => {
  let clock = 0;
  const result = await measureColdStarts({
    runs: 2,
    now: () => clock,
    limitMs: 5000,
    start: () => {
      clock += 10;
      return 'Error type 3';
    },
    probe: () => {
      clock += 1000;
      return false;
    },
  });
  assert.equal(result.failures, 2);
  assert.equal(result.totalTime.n, 0);
  assert.equal(result.drawn.n, 0);
  assert.equal(result.drawn.p95, null);
});

test('p95 is the nearest rank of the sorted samples, however the samples arrive', () => {
  assert.equal(percentile([9, 1, 5, 3, 7, 2, 8, 4, 6, 10, 11], 95), 11);
  assert.equal(percentile([30, 10, 20], 50), 20);
  assert.equal(
    percentile(
      Array.from({ length: 11 }, (_, i) => 11 - i),
      95,
    ),
    11,
  );
});

test('a start without a TotalTime and a start whose screen never draws are told apart, and both count as failures', async () => {
  const run = async (start, drawn) => {
    let clock = 0;
    return measureColdStarts({
      runs: 1,
      now: () => clock,
      limitMs: 3000,
      start: () => {
        clock += 10;
        return start;
      },
      probe: () => {
        clock += 1000;
        return drawn;
      },
    });
  };
  const noTotal = await run('Error type 3', true);
  assert.equal(noTotal.failures, 1);
  assert.equal(noTotal.totalTime.n, 0);
  assert.equal(noTotal.drawn.n, 1);
  const neverDrawn = await run('TotalTime: 700', false);
  assert.equal(neverDrawn.failures, 1);
  assert.equal(neverDrawn.totalTime.n, 1);
  assert.equal(neverDrawn.drawn.n, 0);
});

test('the time is the host clock at the moment the probe says yes, measured from the start command', async () => {
  let clock = 0;
  let calls = 0;
  const result = await measureColdStarts({
    runs: 1,
    now: () => clock,
    start: () => {
      clock += 900;
      return 'TotalTime: 900';
    },
    probe: () => {
      clock += 400;
      calls += 1;
      return calls >= 3;
    },
  });
  assert.equal(result.failures, 0);
  assert.equal(result.drawn.p95, 900 + 3 * 400);
});

test('the loop yields to the event loop between probes, so a proxy served by this same process can answer the app (QA-3.rest)', async () => {
  // The in-process fault proxy needs event-loop turns. A synchronous probe loop starved it in QA-3: the app's requests waited until the
  // 10 s gate deadline and Today was drawn from the cache at about 19 s, whatever the network profile. Here a timer stands for the proxy.
  let served = false;
  setTimeout(() => {
    served = true;
  }, 20);
  const result = await measureColdStarts({
    runs: 1,
    limitMs: 2000,
    start: () => 'TotalTime: 900',
    probe: () => served,
  });
  assert.equal(result.failures, 0, 'the timer fired while the loop was probing');
  assert.ok(result.drawn.max < 1500);
});

test('start and probe may be asynchronous: each is awaited', async () => {
  let probes = 0;
  const result = await measureColdStarts({
    runs: 1,
    start: async () => 'TotalTime: 800',
    probe: async () => {
      probes += 1;
      return probes >= 3;
    },
  });
  assert.equal(result.totalTime.p50, 800);
  assert.equal(probes, 3);
  assert.equal(result.failures, 0);
});

test('the first tab tap after the screen draws is made once per run and its outcome is recorded; a lost tap is a tap failure, not a drawn-time failure', async () => {
  let clock = 0;
  let run = 0;
  const taps = [];
  const result = await measureColdStarts({
    runs: 3,
    now: () => clock,
    start: () => {
      run += 1;
      clock += 100;
      return 'TotalTime: 800';
    },
    probe: () => {
      clock += 400;
      return true;
    },
    afterDrawn: async (n) => {
      taps.push(n);
      return n === 2 ? { registered: false, ms: null } : { registered: true, ms: 300 + n };
    },
  });
  assert.deepEqual(taps, [1, 2, 3]);
  assert.equal(result.failures, 0);
  assert.equal(result.tapFailures, 1);
  assert.deepEqual(
    result.samples.map((s) => s.tap.registered),
    [true, false, true],
  );
  assert.equal(result.tap.n, 2);
  assert.equal(result.tap.max, 303);
});

test('no tap is made on a run whose screen never drew', async () => {
  let clock = 0;
  let taps = 0;
  const result = await measureColdStarts({
    runs: 1,
    now: () => clock,
    limitMs: 2000,
    start: () => 'TotalTime: 800',
    probe: () => {
      clock += 500;
      return false;
    },
    afterDrawn: async () => {
      taps += 1;
      return { registered: true, ms: 1 };
    },
  });
  assert.equal(taps, 0);
  assert.equal(result.failures, 1);
  assert.equal(result.tapFailures, 0);
});
