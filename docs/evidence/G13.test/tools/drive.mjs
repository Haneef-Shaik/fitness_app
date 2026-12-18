// G13.test evidence driver for the journeys on emulator-5690 (own emulator, port 5690) only. Copied from
// docs/evidence/SC-3.exif/tools/drive.mjs, with three commands that type values without printing them:
//   node drive.mjs texts | has | wait | tap | fill | clear | back | hidekeys | shot | scroll   as in SC-3.exif
//   node drive.mjs blank "<label>"                 empty a field (a typed number must not be on a screen that is captured)
//   node drive.mjs assert-clean                    exit 1 if the screen's own text holds a test number or the test code, 2 if it cannot be read
//   node drive.mjs fill-phone "<label>" <n>        type the national digits of the n-th test number (1 to 9) from the replay's config
//   node drive.mjs fill-code "<label>"             type the fixed test code from the replay's config
//   node drive.mjs fill-mail-code "<label>" <address>   type the code in the newest local mail to the address (Mailpit, replay only)
// None of the three prints the number, the code or the mail. Set G13_REPLAY to the replay project directory.
// Drives one emulator only: G13_SERIAL, default emulator-5690. The inbox is the replay's Mailpit: G13_MAIL_PORT, default 60724.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { screenLeaks, testNumbers } from '../../../../scripts/backend/signin-harness.mjs';

const SERIAL = process.env.G13_SERIAL ?? 'emulator-5690';
const ADB = ['-s', SERIAL];
const INBOX = `http://127.0.0.1:${process.env.G13_MAIL_PORT ?? '60724'}`;
const adb = (...args) =>
  execFileSync('adb', [...ADB, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

function dump() {
  try {
    adb('shell', 'rm', '-f', '/sdcard/ui.xml');
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
    return adb('exec-out', 'cat', '/sdcard/ui.xml');
  } catch {
    return '';
  }
}
function nodes() {
  let xml = '';
  for (let i = 0; i < 4 && !xml.includes('<node '); i += 1) {
    xml = dump();
    if (!xml.includes('<node ')) execFileSync('sleep', ['2']);
  }
  const unescape = (v) =>
    v
      .replaceAll('&amp;', '&')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&#10;', '\n')
      .replaceAll('&apos;', "'");
  return [...xml.matchAll(/<node [^>]*>/g)].map((m) => {
    const attr = (name) => unescape(new RegExp(` ${name}="([^"]*)"`).exec(m[0])?.[1] ?? '');
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attr('bounds'));
    return {
      text: attr('text'),
      desc: attr('content-desc'),
      cls: attr('class'),
      box: b ? b.slice(1).map(Number) : null,
    };
  });
}
const centre = ({ box: [l, t, r, b] }) => [Math.round((l + r) / 2), Math.round((t + b) / 2)];
const matches = (n, want, contains) =>
  n.box && [n.text, n.desc].some((v) => (contains ? v.includes(want) : v === want));
const tapAt = ([x, y]) => adb('shell', 'input', 'tap', String(x), String(y));
const sleep = (s) => execFileSync('sleep', [String(s)]);

function fillField(label, text0) {
  sleep(2); // let a keyboard that just opened or closed finish moving the layout before the positions are read
  const list = nodes();
  const inputs = list.filter((n) => n.cls === 'android.widget.EditText' && n.box);
  // The input is found by its own label or content-desc; failing that, the first input below a text node with the label.
  let target = inputs.find((n) => n.desc === label || n.desc.startsWith(`${label}`));
  if (!target) {
    const labelNode = list.find(
      (n) => matches(n, label, false) && n.cls !== 'android.widget.EditText',
    );
    if (labelNode)
      target = inputs
        .filter((n) => n.box[1] >= labelNode.box[1])
        .sort((a, b) => a.box[1] - b.box[1])[0];
  }
  if (!target) {
    console.error(`no input labelled: ${label}`);
    process.exit(1);
  }
  tapAt(centre(target));
  sleep(1);
  adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END');
  for (let i = 0; i < 40; i += 1) adb('shell', 'input', 'keyevent', 'KEYCODE_DEL');
  const text = text0.replaceAll(' ', '%s').replaceAll("'", "'\\''");
  adb('shell', 'input', 'text', `'${text}'`);
}
const replayDir = () => {
  if (!process.env.G13_REPLAY) throw new Error('set G13_REPLAY to the replay project directory');
  return process.env.G13_REPLAY;
};

const [cmd, ...rest] = process.argv.slice(2);
const flags = rest.filter((a) => a.startsWith('--'));
const args = rest.filter((a) => !a.startsWith('--'));
const contains = flags.includes('--contains');

if (cmd === 'texts') {
  for (const n of nodes())
    for (const v of [n.text, n.desc]) if (v) console.log(v.replaceAll('\n', ' | '));
} else if (cmd === 'has') {
  process.exit(nodes().some((n) => matches(n, args[0], contains)) ? 0 : 1);
} else if (cmd === 'wait') {
  const until = Date.now() + Number(args[1] ?? 20) * 1000;
  while (Date.now() < until) {
    if (nodes().some((n) => matches(n, args[0], contains))) process.exit(0);
    sleep(1);
  }
  console.error(`timed out waiting for: ${args[0]}`);
  process.exit(1);
} else if (cmd === 'tap') {
  const hits = nodes().filter((n) => matches(n, args[0], contains));
  const hit = flags.includes('--last') ? hits.at(-1) : hits[0];
  if (!hit) {
    console.error(`not on screen: ${args[0]}`);
    process.exit(1);
  }
  tapAt(centre(hit));
} else if (cmd === 'fill') {
  fillField(args[0], args[1]);
} else if (cmd === 'fill-phone') {
  const { numbers } = testNumbers(replayDir());
  fillField(args[0], numbers[Number(args[1]) - 1].slice(2));
} else if (cmd === 'fill-code') {
  fillField(args[0], testNumbers(replayDir()).code);
} else if (cmd === 'fill-mail-code') {
  const found = await (
    await fetch(`${INBOX}/api/v1/search?query=${encodeURIComponent(`to:"${args[1]}"`)}`)
  ).json();
  const wanted = (found.messages ?? [])[0];
  if (!wanted) {
    console.error('no mail for the address');
    process.exit(1);
  }
  const mail = await (await fetch(`${INBOX}/api/v1/message/${wanted.ID}`)).json();
  const code = /\*(\d{6})\*/.exec(mail.Text ?? '')?.[1];
  if (!code) {
    console.error('no code in the mail');
    process.exit(1);
  }
  fillField(args[0], code);
} else if (cmd === 'clear') {
  for (let i = 0; i < 40; i += 1) adb('shell', 'input', 'keyevent', 'KEYCODE_DEL');
} else if (cmd === 'assert-clean') {
  const list = nodes();
  if (!list.length) {
    console.error('the screen could not be read, so it is not known to be clean');
    process.exit(2);
  }
  const leaks = screenLeaks(
    list.flatMap((n) => [n.text, n.desc]),
    testNumbers(replayDir()),
  );
  if (leaks.length) {
    console.error(`the screen shows ${leaks.join(' and ')}`);
    process.exit(1);
  }
} else if (cmd === 'blank') {
  const list = nodes();
  const input = list.find(
    (n) => n.cls === 'android.widget.EditText' && n.box && n.desc.startsWith(args[0]),
  );
  if (!input) {
    console.error(`no input labelled: ${args[0]}`);
    process.exit(1);
  }
  tapAt(centre(input));
  sleep(1);
  adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END');
  for (let i = 0; i < 40; i += 1) adb('shell', 'input', 'keyevent', 'KEYCODE_DEL');
} else if (cmd === 'tapxy') {
  tapAt([Number(args[0]), Number(args[1])]);
} else if (cmd === 'back') {
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
} else if (cmd === 'hidekeys') {
  // BACK closes the keyboard, but with no keyboard up it leaves the app, so press it once, and only while the keyboard is shown
  if (adb('shell', 'dumpsys', 'input_method').includes('mInputShown=true')) {
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    sleep(1);
  }
} else if (cmd === 'shot') {
  writeFileSync(
    args[0],
    execFileSync('adb', [...ADB, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }),
  );
} else if (cmd === 'scroll') {
  const down = args[0] !== 'up';
  adb('shell', 'input', 'swipe', '540', down ? '1800' : '600', '540', down ? '600' : '1800', '300');
} else {
  console.error('usage: see the header of drive.mjs');
  process.exit(2);
}
