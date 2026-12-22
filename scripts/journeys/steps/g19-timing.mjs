// G19.app (AC08, NF-03, NF-04): two timings on the phone, from the signed-in, joined member on the gym card.
//
//   checkins: N times, Check in from the card, the gym's poster text into the probe build's test field, "G19 test scan". The build logs
//     `FLCHECKIN <stage> <ms since the scan> <phone wall clock>` (apps/mobile/src/features/gym/checkin/checkin-probe.ts). The clock starts at
//     the decoded scan (the test field's button stands in for the camera decode, which is therefore not in the number); `durable` is when the
//     local record was written, `drawn` when the result screen was drawn. Both are read on the phone, so host and adb time are not in them.
//   coldCards: N times, force-stop and open the member's card by its link (`am start -W`), then two readings of the same start:
//     - on the phone's clock (a build with the start-up trace): from the activity manager's launch line to `gym-card-cached`, the commit
//       of the card kept on the phone with its Check in button. Every start's stages and log lines are written out.
//     - from the host: the time until a screenshot matches a reference of the card in its header and its Check in button
//       (screen-probe.mjs). The reference is the card as kept on the phone (the card read is held so it stays on show); the card as the
//       server sent it is a second reference, and each start says which one it matched. Screenshot time (about 0.8 s, QA-3.cold) is in
//       this number, so it is an upper bound. A direct run has no proxy to hold the read, so it has the second reference only.
//
// Nothing here blocks the event loop for long: the fault proxy is served by this same process.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ID } from '../config.mjs';
import { adbAsync, screenshotAsync } from '../device.mjs';
import { decodePng } from '../contrast.mjs';
import { measureColdStarts, percentile } from '../cold-start.mjs';
import { steadyShot, tabTarget } from '../cold-start-run.mjs';
import { START, summariseTrace } from '../trace-summary.mjs';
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

export async function dump(serial) {
  const text = await adbAsync(serial, ['exec-out', 'uiautomator', 'dump', '/dev/tty'], {
    allowFailure: true,
    timeout: 60_000,
  });
  const at = text.indexOf('<?xml');
  return at >= 0 ? text.slice(at) : null;
}

/** The point of the lowest control called `label`, once the screen shows it. */
export async function waitFor(serial, label, limitMs = 30_000) {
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

export const openCardLink = (serial, gymId) =>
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

export async function oneCheckin(serial, poster, labels) {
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

export const PROBE_LABELS = Object.freeze({
  field: 'G19 test poster text',
  button: 'G19 test scan',
});
/** The words of the line under the card while it is the copy kept on this phone (the journeys run in English). */
export const SAVED_LINE = 'Showing what this phone saved';
const CARD_PATH = '/rest/v1/rpc/my_gym_card_v1';

/** The band of a screenshot holding the card's Check in button and its hint; the line above the button names a time and is left out. */
export function checkInBand(buttonY, height) {
  return {
    top: Math.max(0, (buttonY - 90) / height),
    bottom: Math.min(1, (buttonY + 200) / height),
  };
}

/** Which reference a picture of the card matches: 'cached' (kept on the phone), 'live' (as the server sent it) or null. */
export function frameOf({ cached, live }, png) {
  if (cached && cached(png).matches) return 'cached';
  return live(png).matches ? 'live' : null;
}

/** The newest start in a phone log that began after `since`: its stages, and only the lines that are its own. Null when there is none. */
export function startTrace(text, since) {
  const last = summariseTrace(text).runs.at(-1);
  if (!last || !(last.startedAt > since)) return null;
  const lines = text.split('\n');
  const from = lines.reduce((found, line, i) => (START.test(line) ? i : found), 0);
  const own = lines
    .slice(from)
    .filter((line) => START.test(line) || /ReactNativeJS.*FLTRACE /.test(line));
  return { startedAt: last.startedAt, stages: last.stages, lines: own };
}

const logText = (serial) =>
  adbAsync(serial, ['logcat', '-d', '-v', 'epoch', 'ReactNativeJS:I', '*:S'], {
    allowFailure: true,
  });

async function checkins({ serial, dir, poster, gymId, runs }) {
  const labels = PROBE_LABELS;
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

async function coldCards({ serial, dir, gymId, runs, proxy, network }) {
  const start = () => openCardLink(serial, gymId);
  const forceStop = () =>
    adbAsync(serial, ['shell', 'am', 'force-stop', APP_ID], { allowFailure: true });
  // The wait lets the card read finish and be kept, and the late stages reach the log, before anything is stopped.
  const stop = async () => {
    await sleep(3000);
    await forceStop();
  };
  const picture = () => screenshotAsync(serial);
  const open = async () => {
    await stop();
    await start();
    await waitFor(serial, 'Check in', 90_000);
  };
  const referenceOf = async (name) => {
    const png = await steadyShot({ screenshot: picture, pause: sleep, attempts: 20 });
    writeFileSync(join(dir, `cold-card-reference-${name}.png`), png);
    const button = await waitFor(serial, 'Check in');
    return createScreenProbe(png, {
      bands: ['header', 'check-in'],
      extraRegions: { 'check-in': checkInBand(button.y, decodePng(png).height) },
    });
  };
  // A first start by the link fills the card's kept copy and gives the picture of the card as the server sent it.
  await open();
  const live = await referenceOf('live');
  // Then the card as kept on the phone: with the card read held, the copy stays on show.
  let cached = null;
  if (network !== 'direct') {
    proxy.setMode({ mode: 'hold', paths: [CARD_PATH] });
    try {
      await open();
      cached = await referenceOf('cached');
      if (!(await dump(serial))?.includes(SAVED_LINE))
        throw new Error('the card on show does not say it is the copy kept on this phone');
    } finally {
      proxy.setMode({ mode: 'pass' });
    }
  }
  const traceLog = () =>
    adbAsync(
      serial,
      ['logcat', '-d', '-v', 'epoch', 'ActivityTaskManager:I', 'ReactNativeJS:I', '*:S'],
      { allowFailure: true },
    );
  // The starts made for the references are not samples: only a start after the last of them is read.
  let lastStart = summariseTrace(await traceLog()).runs.at(-1)?.startedAt ?? 0;
  const starts = [];
  let number = 0;
  let matched = null;
  const readTrace = async () => {
    const found = startTrace(await traceLog(), lastStart);
    if (!found || number === 0) return;
    lastStart = found.startedAt;
    starts.push({ run: number, frame: matched, stages: found.stages, lines: found.lines });
  };
  const measured = await measureColdStarts({
    runs,
    settle: async () => {
      await sleep(3000);
      await readTrace();
      await forceStop();
    },
    start: () => {
      number += 1;
      matched = null;
      return start();
    },
    probe: async () => {
      matched = frameOf({ cached, live }, await picture());
      return matched !== null;
    },
  });
  await sleep(3000);
  await readTrace();
  const stageValues = (stage) => starts.map((s) => s.stages[stage]).filter((v) => v !== undefined);
  const names = [...new Set(starts.flatMap((s) => Object.keys(s.stages)))];
  const result = {
    kind: 'cold-cards',
    link: 'fitlog://gym/<gym>/card',
    network,
    references: cached ? ['cached', 'live'] : ['live'],
    ...measured,
    phoneClock: {
      cached: summarise(stageValues('gym-card-cached')),
      committed: summarise(stageValues('gym-card-committed')),
    },
    stages: Object.fromEntries(names.map((name) => [name, summarise(stageValues(name))])),
    starts,
  };
  writeFileSync(join(dir, 'g19-cold-card-timing.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

export async function run({ serial, dir, state, args, proxy, network }) {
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
    const gymId = prepared.gymId;
    const result = await coldCards({
      ...{ serial, dir, gymId, proxy, network },
      runs: args.coldCards,
    });
    if (result.failures > 0) problems.push(`${result.failures} cold start(s) never drew the card`);
    problems.push(...budgetProblems('coldCards', result.drawn));
    problems.push(
      ...budgetProblems('coldCards', result.phoneClock.cached).map((p) => `phone clock: ${p}`),
    );
    return { problems, ...result, samples: undefined, starts: undefined };
  }
  throw new Error('g19-timing needs checkins or coldCards');
}
