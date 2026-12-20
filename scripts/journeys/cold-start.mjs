// Cold start of the release build on the phone (QA-3 box 3, QA-3.rest, QA-3.cold). Each run force-stops the app, starts it with `am start -W`
// (Android's own TotalTime: process start to the first frame of the launched activity) and then asks the probe the runner passes in whether
// Today is drawn, about every 0.4 s (a screenshot compared with a reference of Today: `screen-probe.mjs`). The time is the host clock when the
// probe first says yes, measured from the start command, so it is an upper bound by the time one screenshot takes. There is no default
// probe on purpose: the screenshot-size test and the tab bar in the view tree both pass on the DS-6 splash (QA-3.rest). When the screen is
// drawn the first tab tap is made (`afterDrawn`) and its outcome recorded. Pure parsing and the loop are here; the runner gives it the
// allowed adb calls.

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
 * `runs` cold starts. `settle()` stops the app before the clock starts; `start()` performs `am start -W` and returns its text; `probe()` says whether Today is drawn
 * now; `afterDrawn(run)` makes the first tab tap and returns `{ registered, ms }`; `now()` is the host clock in ms. A run whose screen
 * never draws within `limitMs` records null (a failure, not a slow run), and no tap is made for it.
 */
export async function measureColdStarts({
  runs,
  start,
  probe,
  afterDrawn,
  now = Date.now,
  limitMs = 30_000,
  settle = async () => {},
}) {
  if (typeof probe !== 'function')
    throw new Error('measureColdStarts needs a probe of the drawn screen');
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
    const tap = shown !== null && afterDrawn ? await afterDrawn(n + 1) : undefined;
    samples.push({ run: n + 1, totalTimeMs: total, drawnMs: shown, ...(tap ? { tap } : {}) });
  }
  const totals = samples.map((s) => s.totalTimeMs).filter((v) => v !== null);
  const shown = samples.map((s) => s.drawnMs).filter((v) => v !== null);
  const taps = samples.filter((s) => s.tap?.registered).map((s) => s.tap.ms);
  return {
    samples,
    failures: samples.filter((s) => s.totalTimeMs === null || s.drawnMs === null).length,
    tapFailures: samples.filter((s) => s.tap && !s.tap.registered).length,
    totalTime: summary(totals),
    drawn: summary(shown),
    tap: summary(taps),
  };
}
