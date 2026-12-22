// QA-3.cold: where a cold start spends its time, from a phone log of a start-up trace build (`apps/mobile/src/lib/startup-trace.ts`).
// The log is `adb logcat -v epoch` of ActivityTaskManager and ReactNativeJS. A run begins at the ActivityTaskManager START line of the
// journeys app; each FLTRACE line carries the phone's wall clock (JS Date.now), so a stage is that clock minus the launch's, both read
// on the phone. Pure parsing, tested on recorded lines.

export const START =
  /^\s*(\d+\.\d+)\b.*ActivityTaskManager.*START u\d+ \{.*cmp=com\.fitlog\.app\.journeys\//;
const MARK = /FLTRACE (\S+) (\d+) (\d+)/;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

const nearestRank = (values, fraction) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
};

/** `{ runs: [{ startedAt, stages }], median, order }`: milliseconds from each launch to each stage's mark. */
export function summariseTrace(text) {
  const runs = [];
  const order = [];
  for (const line of text.split('\n')) {
    const start = START.exec(line);
    if (start) {
      runs.push({ startedAt: Number(start[1]) * 1000, stages: {} });
      continue;
    }
    const mark = MARK.exec(line);
    const current = runs.at(-1);
    if (!mark || !current) continue;
    const [, stage, , wall] = mark;
    if (!(stage in current.stages))
      current.stages[stage] = Math.round(Number(wall) - current.startedAt);
    if (!order.includes(stage)) order.push(stage);
  }
  const middles = Object.fromEntries(
    order.map((stage) => [
      stage,
      median(runs.map((run) => run.stages[stage]).filter((v) => v !== undefined)),
    ]),
  );
  const high = Object.fromEntries(
    order.map((stage) => [
      stage,
      nearestRank(
        runs.map((run) => run.stages[stage]).filter((v) => v !== undefined),
        0.95,
      ),
    ]),
  );
  return { runs, median: middles, p95: high, order };
}

// node scripts/journeys/trace-summary.mjs <logcat file>
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { readFileSync } = await import('node:fs');
  const out = summariseTrace(readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(
    `${JSON.stringify({ n: out.runs.length, median: out.median, p95: out.p95, order: out.order }, null, 2)}\n`,
  );
}
