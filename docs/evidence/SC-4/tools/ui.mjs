// SC-4 evidence driver: read and drive the app on ONE emulator through adb and uiautomator dumps.
// Derived from docs/evidence/MS-2/ui.mjs, with the serial in SC4_SERIAL (default emulator-5554, the AVD fitlog-test).
// Every adb call carries `-s <serial>`; nothing here ever runs bare adb, kills a server or touches another emulator.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

export const SERIAL = process.env.SC4_SERIAL ?? 'emulator-5554';
if (!/^emulator-\d+$/.test(SERIAL))
  throw new Error(`SC4_SERIAL must be an emulator serial, got ${SERIAL}`);
const adb = (...args) =>
  execFileSync('adb', ['-s', SERIAL, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
export const sh = (...args) => adb('shell', ...args);
export const sleep = (seconds) => execFileSync('sleep', [String(seconds)]);

export function avdName() {
  return adb('emu', 'avd', 'name').split('\n')[0].trim();
}

function dumpOnce() {
  sh('rm', '-f', '/sdcard/ui.xml');
  sh('uiautomator', 'dump', '/sdcard/ui.xml');
  return adb('exec-out', 'cat', '/sdcard/ui.xml');
}
/** A uiautomator dump, retried because a loaded host can return nothing or a stale tree. */
export function dump(attempts = 5) {
  for (let i = 1; i <= attempts; i += 1) {
    try {
      const xml = dumpOnce();
      if (xml.includes('<node ')) return xml;
    } catch (error) {
      if (i === attempts) throw error;
    }
    sleep(2);
  }
  return '';
}
export function nodes(xml = dump()) {
  return [...xml.matchAll(/<node [^>]*>/g)].map((m) => {
    const attr = (name) => new RegExp(`${name}="([^"]*)"`).exec(m[0])?.[1] ?? '';
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attr('bounds'));
    const unescape = (v) =>
      v
        .replaceAll('&amp;', '&')
        .replaceAll('&quot;', '"')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&#10;', '\n');
    return {
      text: unescape(attr('text')),
      desc: unescape(attr('content-desc')),
      box: b ? b.slice(1).map(Number) : null,
      cls: attr('class'),
    };
  });
}
export const allText = (xml) =>
  nodes(xml).flatMap((n) => [n.text, n.desc].filter(Boolean).map((v) => v.replaceAll('\n', ' | ')));
const matches = (n, want, contains) =>
  [n.text, n.desc].some((v) => v && (contains ? v.includes(want) : v === want));
let screenHeight = 0;
/** The window height in px, read once: a node whose centre is below it is scrolled out of view and cannot be tapped. */
const windowHeight = () =>
  (screenHeight ||= Number(/Physical size: \d+x(\d+)/.exec(sh('wm', 'size'))?.[1] ?? 2400));
const onScreen = (n) =>
  n.box && (n.box[1] + n.box[3]) / 2 > 0 && (n.box[1] + n.box[3]) / 2 < windowHeight() - 20;
export function find(want, { contains = false, last = false, xml } = {}) {
  const list = nodes(xml).filter((n) => onScreen(n) && matches(n, want, contains));
  const hit = last ? list.at(-1) : list[0];
  if (!hit) return null;
  const [l, t, r, b] = hit.box;
  return { x: Math.round((l + r) / 2), y: Math.round((t + b) / 2), node: hit };
}
export const tapAt = ({ x, y }) => sh('input', 'tap', String(x), String(y));
export const key = (code) => sh('input', 'keyevent', code);
export const swipeUp = () => sh('input', 'swipe', '540', '1700', '540', '700', '350');
export const swipeDown = () => sh('input', 'swipe', '540', '700', '540', '1700', '350');
export const screenshot = (path) =>
  writeFileSync(
    path,
    execFileSync('adb', ['-s', SERIAL, 'exec-out', 'screencap', '-p'], {
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
execFileSync('sh', ['-c', `adb -s ${SERIAL} exec-out screencap -p > '${path}'`]);

/** Taps the element with this text or content description, scrolling down to find it. Throws when it never appears. */
export function tapText(want, { contains = false, last = false, scrolls = 6 } = {}) {
  for (let i = 0; i <= scrolls; i += 1) {
    const hit = find(want, { contains, last });
    if (hit) {
      tapAt(hit);
      sleep(1);
      return hit;
    }
    if (i < scrolls) {
      swipeUp();
      sleep(1);
    }
  }
  throw new Error(`could not find "${want}" on screen`);
}
export const has = (want, opts = {}) => find(want, { contains: true, ...opts }) !== null;

/** Types into the field with this label (its content description): taps it, clears it, types, hides the keyboard. */
export function typeInto(label, value, { scrolls = 6 } = {}) {
  tapText(label, { last: true, scrolls }); // the field comes after its label in the tree
  key('KEYCODE_MOVE_END');
  for (let i = 0; i < 24; i += 1) key('KEYCODE_DEL');
  if (value) sh('input', 'text', `'${value.replaceAll(' ', '%s')}'`);
  hideKeyboard();
}
/** Closes the soft keyboard only when it is up: a BACK with no keyboard would leave the screen. */
export function hideKeyboard() {
  if (/mInputShown=true/.test(sh('dumpsys', 'input_method'))) key('KEYCODE_BACK');
  sleep(1);
}
/** What the field with this label holds: the dump lists a field as its text followed by its label, so the entry before the last label. */
export function valueOf(label, xml = dump()) {
  const flat = allText(xml);
  const at = flat.lastIndexOf(label);
  return at > 0 && flat[at - 1] !== label ? flat[at - 1] : '';
}
export function waitFor(want, { contains = true, seconds = 20 } = {}) {
  for (let waited = 0; waited <= seconds; waited += 2) {
    if (find(want, { contains })) return true;
    sleep(2);
  }
  return false;
}

if (process.argv[1] && process.argv[1].endsWith('ui.mjs')) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'texts') for (const line of allText(dump())) console.log(line);
  else if (cmd === 'find') {
    const hit = find(rest.filter((a) => !a.startsWith('--'))[0], {
      contains: rest.includes('--contains'),
      last: rest.includes('--last'),
    });
    if (!hit) process.exit(1);
    console.log(`${hit.x} ${hit.y}`);
  } else {
    console.error('usage: ui.mjs texts | find <text> [--contains] [--last]');
    process.exit(2);
  }
}
