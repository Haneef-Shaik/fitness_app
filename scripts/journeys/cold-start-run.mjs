// QA-3.cold: the cold-start step of the CS journey, apart from the runner so it can be tested with a fake phone. It makes a reference
// picture of Today (signed in, steady) and of Train (after one tap on its tab), then runs `measureColdStarts` with a probe that asks
// whether the screenshot looks like the Today reference (`screen-probe.mjs`: not the splash, not a spinner, not "Checking your
// account"), and makes the first tab tap of each run, timing it until the tab bar shows Train selected. Nothing here blocks the event
// loop for long: the fault proxy is served by the same process (QA-3.rest).
import { parseTree } from './a11y-tree.mjs';
import { measureColdStarts } from './cold-start.mjs';
import { sameScreen } from './contrast.mjs';
import { createScreenProbe } from './screen-probe.mjs';

/** How long a first tab tap may take to show its screen before it counts as lost. */
export const TAP_LIMIT_MS = 5000;
const FRAME_GAP_MS = 700;

/** The centre of the tab named `label` in a view tree, as the point a tap goes to. The tab bar is the lowest thing on the screen, so a card of the same name higher up is not it. */
export function tabTarget(xml, label) {
  const found = [];
  const walk = (nodes) => {
    for (const node of nodes) {
      const named = node.text === label || node['content-desc'] === label;
      if (named && node.right > node.left && node.bottom > node.top) found.push(node);
      walk(node.children);
    }
  };
  walk(parseTree(xml));
  const node = found.reduce((low, next) => (low === null || next.top > low.top ? next : low), null);
  if (!node) throw new Error(`The view tree has no "${label}" tab to tap`);
  return {
    x: Math.round((node.left + node.right) / 2),
    y: Math.round((node.top + node.bottom) / 2),
  };
}

/** A picture of the screen once it holds still: the second of two consecutive pictures that match. */
export async function steadyShot({ screenshot, pause, attempts = 10, gapMs = FRAME_GAP_MS }) {
  let previous = await screenshot();
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await pause(gapMs);
    const current = await screenshot();
    if (previous.length > 0 && sameScreen(previous, current)) return current;
    previous = current;
  }
  throw new Error('The screen never held still, so it cannot be a reference');
}

const asProbe = (name, picture, options) => {
  try {
    return createScreenProbe(picture, options);
  } catch (error) {
    throw new Error(`The ${name} reference is not usable: ${error.message}`);
  }
};

/**
 * `adb(args)` and `screenshot()` are asynchronous; `dumpUi()` returns the view tree; `save(name, bytes)` keeps a picture. Returns
 * the measurement and the first run's trace: for each picture taken, its time, size and what the probe found missing.
 */
export async function runColdStart({
  runs,
  adb,
  screenshot,
  dumpUi,
  now = Date.now,
  pause,
  save,
  settle,
  limitMs,
  tapLimitMs = TAP_LIMIT_MS,
  measure = measureColdStarts,
  appStart,
}) {
  const todayShot = await steadyShot({ screenshot, pause });
  const today = asProbe('Today', todayShot);
  save('cold-start-today-reference.png', todayShot);
  const target = tabTarget(dumpUi(), 'Train');
  const tap = () => adb(['shell', 'input', 'tap', String(target.x), String(target.y)]);
  await tap();
  const trainShot = await steadyShot({ screenshot, pause });
  // Train is told by its tab bar (Train selected); its own header is whatever the screen shows and is not compared.
  save('cold-start-train-reference.png', trainShot);
  const train = asProbe('Train', trainShot, { bands: ['tab bar'] });
  if (today(trainShot).matches)
    throw new Error('The Train reference is the same as Today: the tap on the tab changed nothing');

  const trace = [];
  let starts = 0;
  let startedAt = 0;
  const measured = await measure({
    runs,
    now,
    ...(limitMs ? { limitMs } : {}),
    settle,
    start: async () => {
      starts += 1;
      startedAt = now();
      return appStart();
    },
    probe: async () => {
      const shot = await screenshot();
      const verdict = today(shot);
      if (starts === 1) {
        // A new picture is kept when the screen changed a lot since the last one kept: what the start was waiting on.
        const last = trace.filter((entry) => entry.file).at(-1);
        const file =
          shot.length > 0 && (!last || Math.abs(shot.length - last.bytes) > last.bytes * 0.25)
            ? `cold-start-first-run-${trace.length + 1}.png`
            : undefined;
        if (file) save(file, shot);
        trace.push({
          ms: now() - startedAt,
          bytes: shot.length,
          matches: verdict.matches,
          problems: verdict.problems,
          ...(file ? { file } : {}),
        });
      }
      return verdict.matches;
    },
    afterDrawn: async () => {
      const tappedAt = now();
      await tap();
      while (now() - tappedAt < tapLimitMs) {
        if (train(await screenshot()).matches) return { registered: true, ms: now() - tappedAt };
      }
      return { registered: false, ms: null };
    },
  });
  return { measured, trace, target };
}
