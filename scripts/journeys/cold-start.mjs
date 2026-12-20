// QA-3 box 3: cold start of the release build on the phone. Each run force-stops the app, starts it with `am start -W` (Android's own
// TotalTime: process start to the first frame of the launched activity) and then takes a screenshot about every 0.4 s until one is at
// least DRAWN_MIN_BYTES, the screenshot-size test the runner passes in as `probe` (scripts/journeys/run.mjs). The second figure is bounded
// below by how often a screenshot can be taken, so it is an upper bound on the sampling, and it measures "a frame that is not the blank
// spinner", not "the member can act": on a build with the DS-6 splash (about 105 KB) the splash alone passes the size test (QA-3.rest
// found this; QA-3.cold owns a better probe). `actionable()` (the tab bar in the view tree) is only this module's default probe.
// Pure parsing and the loop are here; the runner gives it the allowed adb calls.

/** `am start -W` prints "TotalTime: 812" (milliseconds); a failed start has none. */
export function parseTotalTime(text) {
  const match = /TotalTime:\s*(\d+)/.exec(text);
  return match ? Number(match[1]) : null;
}

const yieldToLoop = () => new Promise((done) => setImmediate(done));

/** Nearest-rank percentile (the same definition as the commit benchmarks use), or null for no samples. */
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const summary = (values) => ({
  n: values.length,
  min: values.length ? Math.min(...values) : null,
  p50: percentile(values, 50),
  p95: percentile(values, 95),
  max: values.length ? Math.max(...values) : null,
});

/**
 * A screen counts as drawn when its screenshot is at least this many bytes. Measured on the phone: the old blank spinner frames were
 * 28-47 KB and a drawn Today over 170 KB, but the DS-6 splash (mark and spinner) is about 105 KB, so it passes this test too.
 */
export const DRAWN_MIN_BYTES = 100_000;

/** True when the view tree shows the member's tab bar (the default probe of `measureColdStarts`; the runner uses the screenshot size). */
export const actionable = (xml) => /(?:text|content-desc)="Train"/.test(xml);

/**
 * `runs` cold starts. `start()` performs one force-stop and `am start -W` and returns its text; `dump()` returns the view tree;
 * `now()` is the host clock in ms. A run that never shows the tab bar within `limitMs` records null (a failure, not a slow run).
 */
export async function measureColdStarts({
  runs,
  start,
  dump,
  probe = () => actionable(dump()),
  now = Date.now,
  limitMs = 30_000,
  settle = async () => {},
}) {
  const samples = [];
  for (let n = 0; n < runs; n += 1) {
    await settle();
    const begun = now();
    const total = parseTotalTime(await start());
    let shown = null;
    while (now() - begun < limitMs) {
      if (await probe()) {
        shown = now() - begun;
        break;
      }
      // The fault proxy runs in this same process: give it event-loop turns, or the app's requests wait until its own deadline.
      await yieldToLoop();
    }
    samples.push({ run: n + 1, totalTimeMs: total, actionableMs: shown });
  }
  const totals = samples.map((s) => s.totalTimeMs).filter((v) => v !== null);
  const shown = samples.map((s) => s.actionableMs).filter((v) => v !== null);
  return {
    samples,
    failures: samples.filter((s) => s.totalTimeMs === null || s.actionableMs === null).length,
    totalTime: summary(totals),
    actionable: summary(shown),
  };
}
