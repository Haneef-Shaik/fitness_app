// Runs the MB-3 durable-commit measurement on one attached Android device or emulator and writes the evidence file.
// Every adb call names the device with `-s`; there is no default, so it can never touch somebody else's emulator.
// usage: node scripts/perf/commit-p95.mjs --serial <adb serial> --out <evidence .md>
//          [--package com.fitlog.app] [--apk <path to the installed release apk, for its SHA-256>]
//          [--reference-device "<make and model, as the owner names it>"] [--timeout-min 20]
// Procedure: docs/evidence/MB-3/commit-p95-procedure.md
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAG, classifyDevice, parseLog, renderEvidence } from './commit-p95-lib.mjs';

const adbBinary = () =>
  process.env.ADB ??
  (process.env.ANDROID_HOME ? `${process.env.ANDROID_HOME}/platform-tools/adb` : 'adb');

export function parseArgs(argv) {
  const out = { package: 'com.fitlog.app', timeoutMin: 20 };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key?.startsWith('--') || value === undefined || value.startsWith('--'))
      throw new Error(`Option ${key} needs a value`);
    const name = key.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (!['serial', 'out', 'package', 'apk', 'referenceDevice', 'timeoutMin'].includes(name))
      throw new Error(`Unknown option ${key}`);
    out[name] = name === 'timeoutMin' ? Number(value) : value;
  }
  if (!out.serial)
    throw new Error('--serial is required: name the device, never rely on a default');
  if (!/^[\w.:-]+$/.test(out.serial))
    throw new Error('--serial has characters an adb serial never has');
  if (!/^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/.test(out.package))
    throw new Error('--package is not an Android package name');
  if (!out.out) throw new Error('--out is required');
  if (!Number.isFinite(out.timeoutMin) || out.timeoutMin <= 0)
    throw new Error('--timeout-min must be positive');
  return out;
}

const adb = (serial, ...args) =>
  execFileSync(adbBinary(), ['-s', serial, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
const prop = (serial, name) => adb(serial, 'shell', 'getprop', name).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function describeDevice(serial) {
  if (adb(serial, 'get-state').trim() !== 'device') throw new Error(`${serial} is not ready`);
  return {
    serial,
    manufacturer: prop(serial, 'ro.product.manufacturer'),
    model: prop(serial, 'ro.product.model'),
    release: prop(serial, 'ro.build.version.release'),
    sdk: prop(serial, 'ro.build.version.sdk'),
    abi: prop(serial, 'ro.product.cpu.abi'),
    qemu: prop(serial, 'ro.kernel.qemu') === '1' || prop(serial, 'ro.boot.qemu') === '1',
  };
}

/** The build must be a release build: a debuggable app runs the JS in a slower mode and would flatter nothing and prove nothing. */
function describeBuild(serial, packageName, apk) {
  const dump = adb(serial, 'shell', 'dumpsys', 'package', packageName);
  if (!dump.includes(`Package [${packageName}]`))
    throw new Error(`${packageName} is not installed on ${serial}`);
  const release = !/flags=\[[^\]]*\bDEBUGGABLE\b/.test(dump);
  if (!release)
    throw new Error(`${packageName} on ${serial} is a debuggable build; install a release build`);
  return {
    packageName,
    release,
    versionName: /versionName=(\S+)/.exec(dump)?.[1] ?? 'unknown',
    apkSha256: apk ? createHash('sha256').update(readFileSync(apk)).digest('hex') : null,
  };
}

async function collect(serial, packageName, timeoutMin) {
  adb(serial, 'logcat', '-c');
  adb(serial, 'shell', 'am', 'force-stop', packageName);
  const component = adb(
    serial,
    'shell',
    'cmd',
    'package',
    'resolve-activity',
    '--brief',
    '-c',
    'android.intent.category.LAUNCHER',
    packageName,
  )
    .trim()
    .split('\n')
    .pop();
  if (!component?.includes('/')) throw new Error(`No launcher activity found for ${packageName}`);
  adb(serial, 'shell', 'am', 'start', '-n', component);
  const deadline = Date.now() + timeoutMin * 60_000;
  while (Date.now() < deadline) {
    await sleep(10_000);
    const tagged = adb(serial, 'logcat', '-d', '-v', 'raw')
      .split('\n')
      .filter((line) => line.includes(TAG));
    if (tagged.some((l) => l.includes(`${TAG} done`) || l.includes(`${TAG} error`))) return tagged;
  }
  throw new Error(
    `No result within ${timeoutMin} minutes. Is the app a benchmark build (EXPO_PUBLIC_COMMIT_BENCHMARK=1)?`,
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const device = describeDevice(args.serial);
  const build = describeBuild(args.serial, args.package, args.apk);
  const kind = classifyDevice({
    serial: args.serial,
    qemu: device.qemu,
    referenceDevice: args.referenceDevice,
  });
  const raw = await collect(args.serial, args.package, args.timeoutMin);
  const result = parseLog(raw.join('\n'));
  const text = renderEvidence({
    result,
    device,
    build,
    kind,
    referenceDevice: args.referenceDevice,
    generatedAt: new Date().toISOString(),
    raw,
  });
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, text);
  process.stdout.write(`${text.split('\n').slice(0, 20).join('\n')}\nwritten: ${args.out}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
