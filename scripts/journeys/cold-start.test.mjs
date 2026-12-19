import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DRAWN_MIN_BYTES,
  actionable,
  measureColdStarts,
  parseTotalTime,
  percentile,
} from './cold-start.mjs';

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

test('the member is ready when the tab bar is drawn, not on a splash or a log-in screen', () => {
  assert.equal(actionable('<node text="Train" class="android.widget.TextView"/>'), true);
  assert.equal(actionable('<node content-desc="Train"/>'), true);
  assert.equal(actionable('<node text="I already have an account"/>'), false);
  assert.equal(actionable('<node text="Train your best self"/>'), false);
});

test('each run starts the app, polls the tree until the tab bar shows, and reports both figures', async () => {
  let clock = 0;
  const now = () => clock;
  let run = 0;
  const result = await measureColdStarts({
    runs: 3,
    now,
    start: () => {
      run += 1;
      clock += 100;
      return `TotalTime: ${700 + run * 10}`;
    },
    dump: () => {
      clock += 1000;
      return clock % 3000 < 1000 ? '<node text="Train"/>' : '<node text="splash"/>';
    },
  });
  assert.deepEqual(
    result.samples.map((s) => s.totalTimeMs),
    [710, 720, 730],
  );
  assert.equal(result.samples.length, 3);
  assert.equal(result.failures, 0);
  assert.equal(result.totalTime.p95, 730);
  assert.ok(result.actionable.p95 >= 1000);
});

test('a run that never shows the tab bar, or never starts, is a failure and not a fast sample', async () => {
  let clock = 0;
  const result = await measureColdStarts({
    runs: 2,
    now: () => clock,
    limitMs: 5000,
    start: () => {
      clock += 10;
      return 'Error type 3';
    },
    dump: () => {
      clock += 1000;
      return '<node text="splash"/>';
    },
  });
  assert.equal(result.failures, 2);
  assert.equal(result.totalTime.n, 0);
  assert.equal(result.actionable.n, 0);
  assert.equal(result.actionable.p95, null);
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

test('a start without a TotalTime and a start whose tab bar never shows are told apart, and both count as failures', async () => {
  const run = async (start, dump) => {
    let clock = 0;
    return measureColdStarts({
      runs: 1,
      now: () => clock,
      limitMs: 3000,
      start: () => {
        clock += 10;
        return start;
      },
      dump: () => {
        clock += 1000;
        return dump;
      },
    });
  };
  const noTotal = await run('Error type 3', '<node text="Train"/>');
  assert.equal(noTotal.failures, 1);
  assert.equal(noTotal.totalTime.n, 0);
  assert.equal(noTotal.actionable.n, 1);
  const noTabs = await run('TotalTime: 700', '<node text="splash"/>');
  assert.equal(noTabs.failures, 1);
  assert.equal(noTabs.totalTime.n, 1);
  assert.equal(noTabs.actionable.n, 0);
});

test('a probe can replace the view-tree read: the start counts as drawn when the probe says so', async () => {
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
  assert.equal(result.actionable.p95, 900 + 3 * 400);
  assert.equal(DRAWN_MIN_BYTES, 100_000);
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
  assert.ok(result.actionable.max < 1500);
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
