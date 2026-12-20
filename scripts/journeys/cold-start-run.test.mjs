import assert from 'node:assert/strict';
import { test } from 'node:test';
import { png } from './png-fixture.mjs';
import { runColdStart, steadyShot, tabTarget } from './cold-start-run.mjs';

const W = 120;
const H = 400;
const BG = [254, 252, 244];
const INK = [40, 40, 30];
const inBand = (y, top, bottom) => y >= top * H && y < bottom * H;
// A screen with a header band and a tab bar whose selected tab is `tab` (0 = Today, 1 = Train), a splash and a spinner.
const screen = ({ header = true, tab = 0 } = {}) =>
  png(W, H, (x, y) => {
    if (header && inBand(y, 0.07, 0.2) && x % 12 < 6) return INK;
    if (tab !== null && inBand(y, 0.9, 0.96) && Math.floor(x / 30) === tab) return [218, 229, 180];
    if (tab !== null && inBand(y, 0.9, 0.96) && x % 30 > 8 && x % 30 < 22) return INK;
    return BG;
  });
const TODAY = screen();
const TRAIN = screen({ tab: 1 });
const TRAIN_HEADER = png(W, H, (x, y) => {
  if (inBand(y, 0.07, 0.2) && x % 8 < 4) return INK;
  if (inBand(y, 0.9, 0.96) && Math.floor(x / 30) === 1) return [218, 229, 180];
  if (inBand(y, 0.9, 0.96) && x % 30 > 8 && x % 30 < 22) return INK;
  return BG;
});
const SPLASH = png(W, H, (x, y) =>
  Math.abs(x - 60) < 25 && Math.abs(y - 200) < 25 ? [207, 255, 32] : BG,
);
const SPLASH_BIG = Buffer.concat([SPLASH, Buffer.alloc(120_000)]); // trailing bytes are ignored by the decoder, like a 105 KB splash
const TREE = (label = 'Train') =>
  `<hierarchy><node text="${label}" content-desc="" clickable="true" bounds="[100,360][220,392]"/></hierarchy>`;

/** A fake phone: frames come from the queue of the current mode; `am start` begins a boot, `input tap` begins a tap. */
function phone({ boot, afterTap = [TRAIN], steadyFrames = TODAY, clock }) {
  const calls = [];
  let queue = [];
  let mode = 'steady';
  const next = (frames) => (frames.length > 1 ? frames.shift() : frames[0]);
  return {
    calls,
    adb: async (args) => {
      calls.push(args.join(' '));
      if (args.includes('start')) {
        mode = 'boot';
        queue = [...boot];
      }
      if (args.includes('tap')) {
        mode = 'tap';
        queue = [...afterTap];
      }
      return 'TotalTime: 900';
    },
    screenshot: async () => {
      clock.t += 400;
      if (mode === 'boot') return next(queue);
      if (mode === 'tap') return next(queue);
      return Buffer.from(steadyFrames);
    },
  };
}
const base = (clock, device, extra = {}) => ({
  runs: 2,
  adb: device.adb,
  screenshot: device.screenshot,
  appStart: () => device.adb(['shell', 'am', 'start', '-W']),
  dumpUi: () => TREE(),
  now: () => clock.t,
  pause: async () => {
    clock.t += 700;
  },
  save: () => {},
  settle: async () => {},
  ...extra,
});

test('tabTarget is the centre of the named tab in the view tree, and a missing tab is an error', () => {
  assert.deepEqual(tabTarget(TREE(), 'Train'), { x: 160, y: 376 });
  assert.deepEqual(tabTarget('<node content-desc="Train" bounds="[0,0][10,20]"/>', 'Train'), {
    x: 5,
    y: 10,
  });
  assert.throws(() => tabTarget(TREE('Today'), 'Train'), /no "Train" tab/);
  assert.throws(
    () => tabTarget('<node text="Train" bounds="[0,0][0,0]"/>', 'Train'),
    /no "Train" tab/,
  );
});

test('tabTarget takes the lowest node of that name, so a card on Today labelled the same is not tapped', () => {
  const tree =
    '<hierarchy><node text="Train" bounds="[20,300][300,400]"/><node text="Train" bounds="[100,2200][220,2300]"/><node text="Train" bounds="[20,900][300,1000]"/></hierarchy>';
  assert.deepEqual(tabTarget(tree, 'Train'), { x: 160, y: 2250 });
});

test('steadyShot returns the second of two matching pictures and gives up on a screen that keeps changing', async () => {
  const frames = [TODAY, TRAIN, TRAIN];
  const got = await steadyShot({ screenshot: async () => frames.shift(), pause: async () => {} });
  assert.equal(got, TRAIN);
  const flip = [TODAY, TRAIN];
  let n = 0;
  await assert.rejects(
    steadyShot({ screenshot: async () => flip[n++ % 2], pause: async () => {}, attempts: 4 }),
    /never held still/,
  );
});

test('the time is when Today is drawn, not when a frame as large as the splash appears', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [SPLASH_BIG, SPLASH_BIG, SPLASH_BIG, TODAY], clock });
  const out = await runColdStart(base(clock, device));
  assert.equal(out.measured.failures, 0);
  // Three splash frames came before Today: four screenshots of 400 ms each after the start.
  assert.ok(out.measured.drawn.p50 >= 1600, `drawn at ${out.measured.drawn.p50} ms`);
  assert.ok(out.trace.slice(0, 3).every((entry) => entry.matches === false));
  assert.equal(out.trace[3].matches, true);
});

test('a start that only ever shows the splash is a failure', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [SPLASH_BIG], clock });
  const out = await runColdStart(base(clock, device, { runs: 1, limitMs: 3000 }));
  assert.equal(out.measured.failures, 1);
  assert.equal(out.measured.drawn.n, 0);
});

test('a run whose Today never draws a header is a failure: the tab bar alone is not Today', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [screen({ header: false })], clock });
  const out = await runColdStart(base(clock, device, { runs: 1, limitMs: 3000 }));
  assert.equal(out.measured.failures, 1);
});

test('the first tab tap is made at the tab, once per run, and registers when the tab bar shows Train selected', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [TODAY], afterTap: [TODAY, TRAIN], clock });
  const out = await runColdStart(base(clock, device, { runs: 2 }));
  assert.equal(out.measured.tapFailures, 0);
  assert.equal(out.measured.tap.n, 2);
  assert.ok(out.measured.tap.p95 > 0);
  const taps = device.calls.filter((call) => call.includes('input tap'));
  // One tap to make the Train reference, then one per run.
  assert.equal(taps.length, 3);
  assert.ok(taps.every((call) => call.endsWith('input tap 160 376')));
});

test('a tap that changes nothing within the bound is a lost tap', async () => {
  const clock = { t: 0 };
  // The Train reference is made first (the phone answers TRAIN once), then every later tap leaves Today.
  let taps = 0;
  const device = phone({ boot: [TODAY], afterTap: [TRAIN], clock });
  const adb = device.adb;
  device.adb = async (args) => {
    const out = await adb(args);
    if (args.includes('tap')) taps += 1;
    return out;
  };
  const shot = device.screenshot;
  device.screenshot = async () => {
    const frame = await shot();
    return taps > 1 ? TODAY : frame;
  };
  const out = await runColdStart(base(clock, device, { runs: 1, tapLimitMs: 2000 }));
  assert.equal(out.measured.failures, 0);
  assert.equal(out.measured.tapFailures, 1);
  assert.equal(out.measured.samples[0].tap.registered, false);
});

test('a Train screen with a different header still counts as Train: the probe looks at its own reference', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [TODAY], afterTap: [TRAIN_HEADER], clock });
  const out = await runColdStart(base(clock, device, { runs: 1 }));
  assert.equal(out.measured.tapFailures, 0);
});

test('a Train screen with no header at all still makes a Train reference: the tab bar is what is compared', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [TODAY], afterTap: [screen({ header: false, tab: 1 })], clock });
  const out = await runColdStart(base(clock, device, { runs: 1 }));
  assert.equal(out.measured.tapFailures, 0);
  assert.equal(out.measured.tap.n, 1);
});

test('a reference that is not a drawn Today (the flow did not reach it) stops the step with a named error', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [TODAY], steadyFrames: SPLASH_BIG, clock });
  await assert.rejects(runColdStart(base(clock, device)), /Today reference/);
});

test('a tap that leaves the reference screen unchanged cannot make a Train reference', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [TODAY], afterTap: [TODAY], clock });
  await assert.rejects(runColdStart(base(clock, device)), /Train reference.*same as Today/);
});

test('the first run keeps a picture when the screen changed a lot, and the trace says what each picture was', async () => {
  const clock = { t: 0 };
  const saved = [];
  const device = phone({ boot: [SPLASH_BIG, TODAY], clock });
  const out = await runColdStart(
    base(clock, device, { runs: 1, save: (name, bytes) => saved.push([name, bytes.length]) }),
  );
  assert.ok(out.trace.length >= 2);
  assert.deepEqual(out.trace[0].problems, ['header', 'tab bar']);
  assert.ok(saved.some(([name]) => /cold-start-first-run-1\.png/.test(name)));
  assert.ok(saved.some(([name]) => /today-reference/.test(name)));
});

test('the trace counts from the start command, the same clock as the drawn time: waiting for `am start -W` is part of it', async () => {
  const clock = { t: 0 };
  const device = phone({ boot: [TODAY], clock });
  const out = await runColdStart(
    base(clock, device, {
      runs: 1,
      appStart: async () => {
        clock.t += 1000;
        return device.adb(['shell', 'am', 'start', '-W']);
      },
    }),
  );
  assert.ok(out.trace[0].ms >= 1400, `first picture at ${out.trace[0].ms} ms`);
  assert.equal(out.trace[0].ms, out.measured.samples[0].drawnMs);
});
