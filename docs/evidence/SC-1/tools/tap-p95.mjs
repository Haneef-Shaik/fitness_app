// SC-1 box 3: drives the tap benchmark build on one named device and writes the evidence file.
// usage: node docs/evidence/SC-1/tools/tap-p95.mjs --serial <adb serial> --package com.fitlog.app.tapbench
//          --apk <apk> --commit <git commit> --out <evidence .md> [--interval-ms 1300] [--timeout-min 25] [--at x,y]
// --at gives the Log set button's centre in screen pixels, for screens uiautomator cannot dump (a running clock keeps the
// screen from going idle); without it the button is found by its accessibility label.
// Every adb call names the device with -s. The app must be a release build made with EXPO_PUBLIC_TAP_BENCHMARK=1.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { TAG, parseLog, renderEvidence } from './tap-p95-lib.mjs';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce((pairs, v, i, all) => (i % 2 ? pairs : [...pairs, [v.slice(2), all[i + 1]]]), []),
);
for (const need of ['serial', 'package', 'apk', 'commit', 'out'])
  if (!args[need]) throw new Error(`--${need} is required`);
if (!/^[\w.:-]+$/.test(args.serial)) throw new Error('bad serial');
if (!/^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/.test(args.package)) throw new Error('bad package');
const interval = Number(args['interval-ms'] ?? 1300);
const timeoutMin = Number(args['timeout-min'] ?? 25);

const adb = (...a) =>
  execFileSync(process.env.ADB ?? 'adb', ['-s', args.serial, ...a], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
const prop = (name) => adb('shell', 'getprop', name).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function device() {
  return {
    serial: args.serial,
    manufacturer: prop('ro.product.manufacturer'),
    model: prop('ro.product.model'),
    release: prop('ro.build.version.release'),
    sdk: prop('ro.build.version.sdk'),
    abi: prop('ro.product.cpu.abi'),
    memTotal: adb('shell', 'cat', '/proc/meminfo').split('\n')[0].replace(/\s+/g, ' ').trim(),
    qemu: prop('ro.kernel.qemu') === '1' || prop('ro.boot.qemu') === '1',
  };
}

function build() {
  const dump = adb('shell', 'dumpsys', 'package', args.package);
  if (!dump.includes(`Package [${args.package}]`))
    throw new Error(`${args.package} is not installed`);
  if (/flags=\[[^\]]*\bDEBUGGABLE\b/.test(dump))
    throw new Error('debuggable build; install a release build');
  return {
    packageName: args.package,
    versionName: /versionName=(\S+)/.exec(dump)?.[1] ?? 'unknown',
    commit: args.commit,
    apkSha256: createHash('sha256').update(readFileSync(args.apk)).digest('hex'),
  };
}

/** The centre of the node whose content-desc is `label`, from a uiautomator dump. */
function centreOf(label) {
  try {
    adb('shell', 'uiautomator', 'dump', '/sdcard/sc1-tap.xml');
  } catch {
    return null;
  }
  const xml = adb('shell', 'cat', '/sdcard/sc1-tap.xml');
  const node = new RegExp(
    `content-desc="${label}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`,
  ).exec(xml);
  if (!node) return null;
  const [x1, y1, x2, y2] = node.slice(1).map(Number);
  return [Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)];
}

// The log is read as a stream from before the launch: a phone's ring buffer can drop the early lines of a long run.
const collected = [];
let stream = null;
function follow() {
  stream = spawn(process.env.ADB ?? 'adb', [
    '-s',
    args.serial,
    'logcat',
    '-v',
    'raw',
    '-s',
    'ReactNativeJS:I',
  ]);
  let rest = '';
  stream.stdout.setEncoding('utf8').on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    collected.push(...lines.map((l) => l.trimEnd()).filter((l) => l.includes(TAG)));
  });
}
const tagged = () => [...collected];

async function main() {
  const info = { device: device(), build: build() };
  adb('logcat', '-c');
  adb('shell', 'am', 'force-stop', args.package);
  follow();
  await sleep(1000);
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  adb('shell', 'monkey', '-p', args.package, '-c', 'android.intent.category.LAUNCHER', '1');
  let target = args.at ? args.at.split(',').map(Number) : null;
  if (target && (target.length !== 2 || !target.every(Number.isInteger)))
    throw new Error('--at must be x,y in screen pixels');
  if (target) {
    for (let i = 0; i < 30 && !tagged().some((l) => l.includes(`${TAG}_READY`)); i++)
      await sleep(2000);
    if (!tagged().some((l) => l.includes(`${TAG}_READY`)))
      throw new Error('the benchmark never became ready');
    await sleep(2000);
  }
  for (let i = 0; i < 30 && !target; i++) {
    await sleep(2000);
    target = centreOf('Log set');
  }
  if (!target) throw new Error('Log set never appeared');
  process.stdout.write(`Log set at ${target.join(',')}\n`);
  const deadline = Date.now() + timeoutMin * 60_000;
  let taps = 0;
  while (Date.now() < deadline) {
    adb('shell', 'input', 'tap', String(target[0]), String(target[1]));
    taps += 1;
    await sleep(interval);
    if (taps % 20 === 0) {
      const lines = tagged();
      process.stdout.write(
        `${taps} taps, ${lines.filter((l) => l.includes(`${TAG} {`)).length} commits\n`,
      );
      if (lines.some((l) => l.includes(`${TAG}_DONE`) || l.includes(`${TAG}_ERROR`))) break;
    }
  }
  await sleep(2000);
  stream.kill();
  const raw = tagged();
  const result = parseLog(raw.join('\n'));
  const text = renderEvidence({ result, ...info, generatedAt: new Date().toISOString(), raw });
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, text);
  process.stdout.write(`${text.split('\n').slice(0, 4).join('\n')}\nwritten: ${args.out}\n`);
}

main().catch((error) => {
  stream?.kill();
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
