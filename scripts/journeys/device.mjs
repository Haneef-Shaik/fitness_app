import { spawnSync } from 'node:child_process';
import { APP_ID, PROXY_PORT } from './config.mjs';

// adb for the journeys. Every call names its serial, and the argument list is checked before it runs: the suite may
// install, stop, clear or remove only its own application id, and reverse only the proxy port. A shared phone's real
// app (com.fitlog.app) and anything else on it are never touched. A phone's hardware serial is never written to
// results: devices are labelled by model and Android version.

const SERIAL = /^[A-Za-z0-9._:-]{1,64}$/;
const PACKAGE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i;
/** Shell commands that name an app: their package arguments must be the journey app. */
const APP_COMMANDS = ['am', 'pm', 'monkey', 'run-as', 'cmd'];
/** Shell commands that only read or press keys. */
const READ_ONLY_SHELL = ['getprop', 'cat', 'input', 'settings', 'dumpsys'];

/** Serials of the attached devices adb may use (state `device`). */
export function parseDevices(text) {
  return text
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial);
}

/** The full adb argument list for one call on `serial`, refused if it would touch another app or port. */
export function adbArgs(serial, args) {
  if (!SERIAL.test(serial ?? '')) throw new Error('A plain device serial is required');
  const touchesApps =
    ['uninstall', 'install'].includes(args[0]) ||
    (args[0] === 'shell' && APP_COMMANDS.includes(args[1]));
  const packages = touchesApps
    ? args
        .map((arg) => arg.split('/')[0])
        .filter((arg) => PACKAGE.test(arg) && !arg.endsWith('.apk'))
    : [];
  if (args[0] === 'shell' && !touchesApps && !READ_ONLY_SHELL.includes(args[1]))
    throw new Error(`refusing adb shell ${args[1]}: not a command the journeys use`);
  if (packages.some((name) => name !== APP_ID))
    throw new Error(
      `refusing an adb call on ${packages.join(', ')}: only ${APP_ID} may be touched`,
    );
  if (args[0] === 'reverse') {
    const allowed = [`tcp:${PROXY_PORT}`];
    const add = args.length === 3 && allowed.includes(args[1]) && args[2] === args[1];
    const remove = args.length === 3 && args[1] === '--remove' && allowed.includes(args[2]);
    if (!add && !remove)
      throw new Error(`refusing adb reverse ${args.slice(1).join(' ')}: only tcp:${PROXY_PORT}`);
  }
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
