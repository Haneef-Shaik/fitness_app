// G19.app (AC08, NF-03, NF-04): two timings on the phone, from the signed-in, joined member on the gym card.
//
//   checkins: N times, Check in from the card, the gym's poster text into the probe build's test field, "G19 test scan". The build logs
//     `FLCHECKIN <stage> <ms since the scan> <phone wall clock>` (apps/mobile/src/features/gym/checkin/checkin-probe.ts). The clock starts at
//     the decoded scan (the test field's button stands in for the camera decode, which is therefore not in the number); `durable` is when the
//     local record was written, `drawn` when the result screen was drawn. Both are read on the phone, so host and adb time are not in them.
//   coldCards: N times, force-stop and open the member's card by its link (`am start -W`), then the time until a screenshot matches a
//     reference of the steady card in its header and its Check in button (screen-probe.mjs). Host screenshot time (about 0.8 s, QA-3.cold) is
//     in this number, so it is an upper bound.
//
// Nothing here blocks the event loop for long: the fault proxy is served by this same process.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ID } from '../config.mjs';
import { adbAsync, screenshotAsync } from '../device.mjs';
import { decodePng } from '../contrast.mjs';
import { measureColdStarts, percentile } from '../cold-start.mjs';
import { steadyShot, tabTarget } from '../cold-start-run.mjs';
import { summariseTrace } from '../trace-summary.mjs';
import { createScreenProbe } from '../screen-probe.mjs';

const LINE = /ReactNativeJS.*FLCHECKIN (scan|durable|drawn) (\d+) (\d+)/;

/** The check-in runs in a phone log: `[{ scan, durable, drawn, wall }]`, milliseconds since each run's scan. A run begins at its `scan` line. */
export function parseCheckinLog(text) {
  const runs = [];
  for (const line of text.split('\n')) {
    const match = LINE.exec(line);
    if (!match) continue;
    const [, stage, ms, wall] = match;
    if (stage === 'scan') runs.push({ scan: Number(ms), wall: Number(wall) });
    else if (runs.length > 0) runs.at(-1)[stage] = Number(ms);
  }
  return runs;
}

/** n, min, p50, p95 (nearest rank) and max of the values; nulls for no values. */
export function summarise(values) {
  if (values.length === 0) return { n: 0, min: null, p50: null, p95: null, max: null };
  return {
    n: values.length,
    min: Math.min(...values),
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: Math.max(...values),
  };
}

/** AC08/NF-03 and NF-04: the budgets, and the sample a result needs to count as evidence. */
export const BUDGETS = Object.freeze({ checkinMs: 3000, coldCardMs: 3500, minRuns: 30 });

/** What a timing result says against its budget: a miss, or a sample too small to be evidence, is a problem (the result is still written). */
export function budgetProblems(kind, { p95, n }) {
  const [what, limit] =
    kind === 'checkins'
      ? ['scan to result p95', BUDGETS.checkinMs]
      : ['cold start to the card p95', BUDGETS.coldCardMs];
  const problems = [];
  if (n < BUDGETS.minRuns)
    problems.push(`only ${n} sample(s): at least ${BUDGETS.minRuns} are evidence`);
  if (p95 === null) problems.push(`${what}: no samples`);
  else if (!(p95 < limit)) problems.push(`${what} is ${p95} ms, the budget is under ${limit} ms`);
  return problems;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function dump(serial) {
  const text = await adbAsync(serial, ['exec-out', 'uiautomator', 'dump', '/dev/tty'], {
    allowFailure: true,
    timeout: 60_000,
  });
  const at = text.indexOf('<?xml');
  return at >= 0 ? text.slice(at) : null;
}

/** The point of the lowest control called `label`, once the screen shows it. */
async function waitFor(serial, label, limitMs = 30_000) {
  const until = Date.now() + limitMs;
  for (;;) {
    const xml = await dump(serial);
    if (xml) {
      try {
        return tabTarget(xml, label);
      } catch {
        // not drawn yet
      }
    }
    if (Date.now() > until) throw new Error(`"${label}" never showed on the screen`);
    await sleep(300);
  }
}

const tap = ({ x, y }, serial) => adbAsync(serial, ['shell', 'input', 'tap', String(x), String(y)]);

/** Opens the member's card by its link in the suite app (the card's scroll position and any screen in the way are left behind). */
async function openCard(serial, gymId) {
  // A card scrolled past its Check in button stays scrolled when its own link is opened again (the same screen), so the app is stopped first.
  await adbAsync(serial, ['shell', 'am', 'force-stop', APP_ID], { allowFailure: true });
  await sleep(1500);
  await openCardLink(serial, gymId);
  await waitFor(serial, 'Check in', 60_000);
}

const openCardLink = (serial, gymId) =>
  adbAsync(
    serial,
    [
      'shell',
      'am',
      'start',
      '-W',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `fitlog://gym/${gymId}/card`,
      '-n',
      `${APP_ID}/com.fitlog.app.MainActivity`,
    ],
    { allowFailure: true },
  );

async function oneCheckin(serial, poster, labels) {
  await tap(await waitFor(serial, 'Check in'), serial);
  await tap(await waitFor(serial, labels.field), serial);
  await sleep(500);
  await adbAsync(serial, ['shell', 'input', 'text', poster]);
  await sleep(500);
  // Back closes the keyboard when it is up; the test button is then in view.
  await adbAsync(serial, ['shell', 'input', 'keyevent', '4']);
  await sleep(500);
  const button = await waitFor(serial, labels.button);
  const seen = parseCheckinLog(await logText(serial)).length;
  await tap(button, serial);
  const until = Date.now() + 20_000;
  for (;;) {
    const runs = parseCheckinLog(await logText(serial));
    const run = runs.length > seen ? runs.at(-1) : null;
    if (run && run.drawn !== undefined) return run;
    if (Date.now() > until) return null;
    await sleep(250);
  }
}

const logText = (serial) =>
  adbAsync(serial, ['logcat', '-d', '-v', 'epoch', 'ReactNativeJS:I', '*:S'], {
    allowFailure: true,
  });

async function checkins({ serial, dir, poster, gymId, runs }) {
  const labels = { field: 'G19 test poster text', button: 'G19 test scan' };
  const samples = [];
  let failures = 0;
  for (let n = 1; n <= runs; n += 1) {
    let run = null;
    let measured = null;
    let recovered = false;
    for (let attempt = 1; attempt <= 2 && run === null; attempt += 1) {
      try {
        run = await oneCheckin(serial, poster, labels);
        // A timing read is kept even if the way back to the card then fails: the screen is put right below, and the run is not made twice.
        if (run) measured = run;
        // Back to the card: the result screen's Done.
        await tap(await waitFor(serial, 'Done', 15_000), serial);
        await waitFor(serial, 'Check in', 15_000);
      } catch (error) {
        // What was on the screen when a run could not go on, kept with the results.
        writeFileSync(
          join(dir, `g19-stuck-run-${n}-attempt-${attempt}.png`),
          await screenshotAsync(serial),
        );
        writeFileSync(
          join(dir, `g19-stuck-run-${n}-attempt-${attempt}.txt`),
          `${error instanceof Error ? error.message : String(error)}\n`,
        );
        run = measured;
        if (run) {
          recovered = true;
          await openCard(serial, gymId);
          await sleep(3000);
        } else if (attempt === 2) {
          failures += 1;
          samples.push({ run: n, error: 'the screen did not reach the card again' });
        } else {
          // One recovery per run, said in the evidence: the card is opened again by its link and the run is made again.
          recovered = true;
          await openCard(serial, gymId);
          await sleep(3000);
        }
      }
    }
    if (failures >= 5) break;
    if (run)
      samples.push({
        run: n,
        durableMs: run.durable,
        drawnMs: run.drawn,
        ...(recovered ? { recovered: true } : {}),
      });
    else if (!samples.some((x) => x.run === n)) {
      failures += 1;
      samples.push({ run: n, error: 'no check-in log line within 20 s' });
    }
    await sleep(2000);
  }
  const good = samples.filter((s) => s.drawnMs !== undefined);
  const result = {
    kind: 'checkins',
    runs,
    failures: samples.filter((x) => x.error).length,
    recovered: samples.filter((x) => x.recovered).length,
    durable: summarise(good.map((s) => s.durableMs)),
    drawn: summarise(good.map((s) => s.drawnMs)),
    samples,
  };
  writeFileSync(join(dir, 'g19-checkin-timing.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

async function coldCards({ serial, dir, gymId, runs }) {
  const link = `fitlog://gym/${gymId}/card`;
  const start = () =>
    adbAsync(
      serial,
      ['shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', link, '-n'].concat(
        `${APP_ID}/com.fitlog.app.MainActivity`,
      ),
      { allowFailure: true },
    );
  const stop = async () => {
    await sleep(3000);
    await adbAsync(serial, ['shell', 'am', 'force-stop', APP_ID], { allowFailure: true });
  };
  // A first start by the link fills the card's saved copy and gives the reference picture of the steady card.
  await stop();
  await start();
  // The card's own button, not the workspace loader, is what the reference must show.
  await waitFor(serial, 'Check in', 90_000);
  const picture = () => screenshotAsync(serial);
  const reference = await steadyShot({ screenshot: picture, pause: sleep, attempts: 20 });
  writeFileSync(join(dir, 'cold-card-reference.png'), reference);
  const button = await waitFor(serial, 'Check in');
  const { height } = decodePng(reference);
  const region = {
    top: Math.max(0, (button.y - 250) / height),
    bottom: Math.min(1, (button.y + 250) / height),
  };
  const probe = createScreenProbe(reference, {
    bands: ['header', 'check-in'],
    extraRegions: { 'check-in': region },
  });
  // On the phone's own clock (a build with the start-up trace): from the activity manager's launch line to the card's Check in button.
  const traceLog = () =>
    adbAsync(
      serial,
      ['logcat', '-d', '-v', 'epoch', 'ActivityTaskManager:I', 'ReactNativeJS:I', '*:S'],
      { allowFailure: true },
    );
  const onPhone = [];
  let lastStart = 0;
  const readTrace = async () => {
    const last = summariseTrace(await traceLog()).runs.at(-1);
    if (last && last.startedAt > lastStart && last.stages['gym-card-committed'] !== undefined) {
      lastStart = last.startedAt;
      onPhone.push(last.stages['gym-card-committed']);
    }
  };
  const measured = await measureColdStarts({
    runs,
    settle: async () => {
      await readTrace();
      await stop();
    },
    start,
    probe: async () => probe(await picture()).matches,
  });
  await sleep(1500);
  await readTrace();
  const result = {
    kind: 'cold-cards',
    link: 'fitlog://gym/<gym>/card',
    ...measured,
    phoneClock: summarise(onPhone),
  };
  writeFileSync(join(dir, 'g19-cold-card-timing.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

export async function run({ serial, dir, state, args }) {
  const prepared = state.prepared;
  const problems = [];
  if (args.checkins) {
    const poster = prepared?.flowEnv?.POSTER_TEXT;
    if (!poster) throw new Error('the journey seeded no poster text');
    const result = await checkins({
      serial,
      dir,
      poster,
      gymId: prepared.gymId,
      runs: args.checkins,
    });
    if (result.failures > 0) problems.push(`${result.failures} check-in run(s) gave no timing`);
    // The result on screen (drawn) is the later of the two stages, so it is the one held to the budget; durable is earlier and is reported too.
    problems.push(...budgetProblems('checkins', result.drawn));
    return { problems, ...result, samples: undefined };
  }
  if (args.coldCards) {
    const result = await coldCards({ serial, dir, gymId: prepared.gymId, runs: args.coldCards });
    if (result.failures > 0) problems.push(`${result.failures} cold start(s) never drew the card`);
    problems.push(...budgetProblems('coldCards', result.drawn));
    // The phone's own clock is reported beside it; the budget it is held to is stated in the evidence, not here.
    return { problems, ...result, samples: undefined };
  }
  throw new Error('g19-timing needs checkins or coldCards');
}
