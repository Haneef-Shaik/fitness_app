import { execFile, spawnSync } from 'node:child_process';
import { APP_ID, JOURNEY_API_URL, PROXY_PORT } from './config.mjs';

// adb for the journeys. Every call names its serial, and the argument list must match one allowed shape exactly: the
// suite may install, stop, clear or remove only its own application id, and reverse only the proxy port. A shared phone's real
// app (com.fitlog.app) and anything else on it are never touched. A phone's hardware serial is never written to
// results: devices are labelled by model and Android version.

const SERIAL = /^[A-Za-z0-9._:-]{1,64}$/;
const PORT = `tcp:${PROXY_PORT}`;
/** The replay's own API port: the one other port the proxy port may lead to (the direct cold-start run, QA-3.rest). */
const REPLAY_API = `tcp:${new URL(JOURNEY_API_URL).port}`;
/** An APK path: no shell metacharacters or spaces, ending .apk (install runs on the host, not in a device shell). */
const APK_PATH = /^[A-Za-z0-9._/+-]+\.apk$/;
/** The one link the suite may open: the app's auth callback with a code (the reset flow), nothing after it. */
const CALLBACK_LINK = /^fitlog:\/\/\/?auth\/callback\?code=[A-Za-z0-9_-]{8,128}$/;
/** G19.app: the gym card link a timing run opens, and the poster text the probe build's test field is given (`FLP1.<gym>.<version>.<32 hex>`). */
const GYM_CARD_LINK = /^fitlog:\/\/gym\/[0-9a-f-]{36}\/card$/;
const POSTER_TEXT = /^FLP1\.[A-Za-z0-9-]{1,64}\.\d{1,6}\.[0-9a-f]{32}$/;
const PROPERTY = /^ro\.[a-z0-9._]+$/;

/**
 * Every adb call the journeys make, as exact argument shapes. Anything else is refused, so no call can clear, stop,
 * uninstall or change another app, or any device setting but airplane mode (AP-6), and no token can smuggle a second command into `adb shell`
 * (which joins its arguments into one device shell line).
 */
const ALLOWED = [
  (a) => a.length === 3 && a[0] === 'install' && a[1] === '-r' && APK_PATH.test(a[2]),
  (a) => a.length === 2 && a[0] === 'uninstall' && a[1] === APP_ID,
  (a) => a.length === 4 && a[0] === 'shell' && a[1] === 'pm' && a[2] === 'clear' && a[3] === APP_ID,
  (a) =>
    a.length === 4 && a[0] === 'shell' && a[1] === 'am' && a[2] === 'force-stop' && a[3] === APP_ID,
  (a) => a.length === 3 && a[0] === 'shell' && a[1] === 'getprop' && PROPERTY.test(a[2]),
  (a) => a.length === 3 && a[0] === 'shell' && a[1] === 'cat' && a[2] === '/proc/meminfo',
  // QA-3: reads the screen's view tree (to find the soft keyboard and the focused input); it changes nothing on the phone.
  (a) =>
    a.length === 4 &&
    a[0] === 'exec-out' &&
    a[1] === 'uiautomator' &&
    a[2] === 'dump' &&
    a[3] === '/dev/tty',
  // QA-3: the same read with every window (the soft keyboard is a window of its own, which the plain dump leaves out).
  (a) =>
    a.length === 5 &&
    a[0] === 'exec-out' &&
    a[1] === 'uiautomator' &&
    a[2] === 'dump' &&
    a[3] === '--windows' &&
    a[4] === '/dev/tty',
  // QA-3: the window manager's state, read only to find where the soft keyboard starts (its inset frame).
  (a) => a.length === 3 && a[0] === 'shell' && a[1] === 'dumpsys' && a[2] === 'window',
  // QA-3: one screenshot. The cold start timing compares it with a reference picture of Today (QA-3.cold); the first one of a run is kept as evidence.
  (a) => a.length === 3 && a[0] === 'exec-out' && a[1] === 'screencap' && a[2] === '-p',
  // QA-3: a timed cold start of the suite's own app only (`am start -W` waits for the first frame and prints TotalTime).
  (a) =>
    a.length === 6 &&
    a[0] === 'shell' &&
    a[1] === 'am' &&
    a[2] === 'start' &&
    a[3] === '-W' &&
    a[4] === '-n' &&
    a[5] === `${APP_ID}/com.fitlog.app.MainActivity`,
  // QA-3.cold: the first tab tap after a cold start, at a point on the screen (digits only, at most four each).
  (a) =>
    a.length === 5 &&
    a[0] === 'shell' &&
    a[1] === 'input' &&
    a[2] === 'tap' &&
    /^\d{1,4}$/.test(a[3]) &&
    /^\d{1,4}$/.test(a[4]),
  // G19.app: a timed cold start that opens the member's gym card by its link, in the suite app only (`am start -W` prints TotalTime).
  (a) =>
    a.length === 10 &&
    a[0] === 'shell' &&
    a[1] === 'am' &&
    a[2] === 'start' &&
    a[3] === '-W' &&
    a[4] === '-a' &&
    a[5] === 'android.intent.action.VIEW' &&
    a[6] === '-d' &&
    GYM_CARD_LINK.test(a[7]) &&
    a[8] === '-n' &&
    a[9] === `${APP_ID}/com.fitlog.app.MainActivity`,
  // G19.app: the poster text typed into the probe build's test field, and Back (key 4) to close the keyboard; nothing else of `input`.
  (a) =>
    a.length === 4 &&
    a[0] === 'shell' &&
    a[1] === 'input' &&
    a[2] === 'text' &&
    POSTER_TEXT.test(a[3]),
  (a) =>
    a.length === 4 && a[0] === 'shell' && a[1] === 'input' && a[2] === 'keyevent' && a[3] === '4',
  // G19.app: the app's own log lines (FLCHECKIN stages), read and never cleared: the tag is the JavaScript console of React Native.
  // `*:S` silences every other tag: the shared phone's other apps are not read.
  (a) =>
    a.length === 6 &&
    a[0] === 'logcat' &&
    a[1] === '-d' &&
    a[2] === '-v' &&
    a[3] === 'epoch' &&
    a[4] === 'ReactNativeJS:I' &&
    a[5] === '*:S',
  // G19.app: the same read with the activity manager's launch lines, to date each cold start on the phone's own clock (QA-3.cold's method).
  (a) =>
    a.length === 7 &&
    a[0] === 'logcat' &&
    a[1] === '-d' &&
    a[2] === '-v' &&
    a[3] === 'epoch' &&
    a[4] === 'ActivityTaskManager:I' &&
    a[5] === 'ReactNativeJS:I' &&
    a[6] === '*:S',
  (a) =>
    a.length === 3 && a[0] === 'reverse' && a[1] === PORT && (a[2] === PORT || a[2] === REPLAY_API),
  (a) => a.length === 3 && a[0] === 'reverse' && a[1] === '--remove' && a[2] === PORT,
  // AP-6: airplane mode for the offline reads journey: read, on and off, nothing else of `cmd`. The journey puts it back.
  (a) =>
    (a.length === 4 || (a.length === 5 && (a[4] === 'enable' || a[4] === 'disable'))) &&
    a[0] === 'shell' &&
    a[1] === 'cmd' &&
    a[2] === 'connectivity' &&
    a[3] === 'airplane-mode',
  // QA-3.rest: the reset link opened in the suite app only (the app's callback with a code and nothing else).
  (a) =>
    a.length === 9 &&
    a[0] === 'shell' &&
    a[1] === 'am' &&
    a[2] === 'start' &&
    a[3] === '-a' &&
    a[4] === 'android.intent.action.VIEW' &&
    a[5] === '-d' &&
    CALLBACK_LINK.test(a[6]) &&
    a[7] === '-p' &&
    a[8] === APP_ID,
];

/** Serials of the attached devices adb may use (state `device`). */
export function parseDevices(text) {
  return text
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial);
}

/** The full adb argument list for one call on `serial`; refused unless it is one of the allowed shapes. */
export function adbArgs(serial, args) {
  if (!SERIAL.test(serial ?? '')) throw new Error('A plain device serial is required');
  if (!Array.isArray(args) || !ALLOWED.some((allowed) => allowed(args)))
    throw new Error(`refusing adb ${JSON.stringify(args)}: not a call the journeys make`);
  return ['-s', serial, ...args];
}

export function adb(serial, args, { allowFailure = false, timeout = 180_000 } = {}) {
  const run = spawnSync('adb', adbArgs(serial, args), { encoding: 'utf8', timeout });
  if (!allowFailure && run.status !== 0)
    throw new Error(
      `adb ${args.slice(0, 3).join(' ')} failed (${run.error?.message ?? `exit ${run.status}`})`,
    );
  return run.stdout ?? '';
}

export function attachedDevices() {
  const run = spawnSync('adb', ['devices', '-l'], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error('adb devices failed; is the Android SDK on PATH?');
  return parseDevices(run.stdout);
}

/** Model, Android version, ABI and RAM; no serial. `memKb` is MemTotal from /proc/meminfo. */
export function describeDevice(serial, props, memKb) {
  return {
    kind: props['ro.kernel.qemu'] === '1' || serial.startsWith('emulator-') ? 'emulator' : 'phone',
    model: props['ro.product.model'],
    brand: props['ro.product.brand'],
    android: props['ro.build.version.release'],
    sdk: Number(props['ro.build.version.sdk']),
    abi: props['ro.product.cpu.abi'],
    ramGb: Math.round((memKb / 1024 / 1024) * 10) / 10,
  };
}

export const deviceLabel = (device) =>
  `${device.kind}-${device.model}-android${device.android}`.replace(/[^A-Za-z0-9._-]/g, '_');

const PROPS = [
  'ro.product.model',
  'ro.product.brand',
  'ro.build.version.release',
  'ro.build.version.sdk',
  'ro.product.cpu.abi',
  'ro.kernel.qemu',
];

export function readDevice(serial) {
  const props = Object.fromEntries(
    PROPS.map((name) => [name, adb(serial, ['shell', 'getprop', name]).trim()]),
  );
  const memKb = Number(
    /MemTotal:\s+(\d+)/.exec(adb(serial, ['shell', 'cat', '/proc/meminfo']))?.[1] ?? 0,
  );
  return describeDevice(serial, props, memKb);
}

/** The view tree on screen right now, as uiautomator's XML. Not while Maestro is running a flow (two drivers of the phone's accessibility service break each other). */
export function dumpUi(serial, { windows = false, attempts = 5, pauseMs = 2000 } = {}) {
  const args = windows
    ? ['exec-out', 'uiautomator', 'dump', '--windows', '/dev/tty']
    : ['exec-out', 'uiautomator', 'dump', '/dev/tty'];
  // uiautomator now and then answers with an error instead of a tree (the screen was busy): a few tries before giving up.
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const text = adb(serial, args, { timeout: 60_000, allowFailure: attempt < attempts });
    const start = text.indexOf('<?xml');
    if (start >= 0) return text.slice(start);
    if (attempt < attempts) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pauseMs);
  }
  throw new Error('uiautomator did not return a view tree');
}

/** A screenshot of the phone right now (PNG bytes), or an empty buffer when it could not be taken. */
export function screenshot(serial) {
  const run = spawnSync('adb', adbArgs(serial, ['exec-out', 'screencap', '-p']), {
    timeout: 30_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return run.status === 0 && run.stdout ? run.stdout : Buffer.alloc(0);
}

/** The window manager's inset frame of the soft keyboard: its top edge in pixels while it is shown, null when it is hidden. */
export function parseImeTop(text) {
  const shown = [...text.matchAll(/type=ime frame=\[\d+,(\d+)\]\[\d+,\d+\][^\n]*?visible=true/g)];
  return shown.length ? Math.min(...shown.map((m) => Number(m[1]))) : null;
}

export const imeTop = (serial) => parseImeTop(adb(serial, ['shell', 'dumpsys', 'window']));

/** Like `adb`, but does not block the event loop: the fault proxy is served by this same process (QA-3.rest, cold start). */
export function adbAsync(serial, args, { allowFailure = false, timeout = 180_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      'adb',
      adbArgs(serial, args),
      { encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout) => {
        if (error && !allowFailure)
          reject(
            new Error(
              `adb ${args.slice(0, 3).join(' ')} failed (${error.code ?? error.signal ?? 'error'})`,
            ),
          );
        else resolve(stdout ?? '');
      },
    );
  });
}

/** Like `screenshot`, without blocking the event loop. */
export function screenshotAsync(serial) {
  return new Promise((resolve) => {
    execFile(
      'adb',
      adbArgs(serial, ['exec-out', 'screencap', '-p']),
      { encoding: 'buffer', timeout: 30_000, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout) => resolve(!error && stdout ? stdout : Buffer.alloc(0)),
    );
  });
}
