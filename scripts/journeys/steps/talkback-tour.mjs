// QA-3.rest box 2, TalkBack. A step of the TB journey, run on the phone with the member already signed in (by the flow before it, with
// TalkBack still off, because Maestro's taps are plain taps and TalkBack answers only to double taps). It switches TalkBack on through
// Settings, opens the app, and goes through the main screens with double taps on named controls, as a TalkBack user does. For each screen it
// records a screenshot (TalkBack's focus ring is drawn on it) and every control's name, role and state from the view tree, which is what
// TalkBack reads out. It then switches TalkBack off again. TalkBack keeps no spoken-text log, so what it says is read from the tree, not heard.
// The phone wrapper (DS_MODES=watch) turns TalkBack off if this step stops half way.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nameOf, parseTree } from '../a11y-tree.mjs';
import { APP_ID } from '../config.mjs';

const TALKBACK = 'com.google.android.marvin.talkback';
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Every node with a name, flattened; role is the last part of its class. */
export function describeNodes(xml) {
  const out = [];
  const visit = (nodes) => {
    for (const n of nodes) {
      const name = nameOf(n).trim();
      // A control with no name is kept (with an empty name): it is the finding, the thing TalkBack would read as just "button".
      if (
        (name || n.clickable === 'true') &&
        n.right > n.left &&
        n.bottom > n.top &&
        n.package === APP_ID
      )
        out.push({
          name: name.slice(0, 80),
          role: n.class?.split('.').at(-1) ?? 'node',
          clickable: n.clickable === 'true',
          checked: n.checked === 'true' ? true : n.checkable === 'true' ? false : undefined,
          focused: n.focused === 'true' || undefined,
          bounds: [n.left, n.top, n.right, n.bottom],
        });
      visit(n.children);
    }
  };
  visit(parseTree(xml));
  return out;
}

/** What the controls of a described screen that TalkBack would read with no name are. */
export const unnamedControls = (nodes) => nodes.filter((n) => n.clickable && !n.name);

/**
 * The centre of the first node whose text or description is exactly `label` (or matches it as a regular expression). With `packages`,
 * only nodes whose package starts with one of those count: the restore runs from a trap and the foreground app can be any app.
 */
export function centreOf(xml, label, packages = null) {
  const want = label instanceof RegExp ? label : null;
  let found = null;
  const visit = (nodes) => {
    for (const n of nodes) {
      const names = [n.text, n['content-desc']];
      if (
        !found &&
        (!packages || packages.some((p) => (n.package ?? '').startsWith(p))) &&
        names.some((v) => (want ? want.test(v ?? '') : v === label)) &&
        n.right > n.left
      )
        found = [Math.round((n.left + n.right) / 2), Math.round((n.top + n.bottom) / 2)];
      visit(n.children);
    }
  };
  visit(parseTree(xml));
  return found;
}

export function driver(serial) {
  const adb = (...args) =>
    execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const dump = () => {
    for (let i = 0; i < 5; i += 1) {
      try {
        const text = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
        const at = text.indexOf('<?xml');
        if (at >= 0) return text.slice(at);
      } catch {
        // busy screen: try again
      }
      sleep(1500);
    }
    throw new Error('uiautomator did not return a view tree');
  };
  const png = () =>
    execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
      maxBuffer: 64 * 1024 * 1024,
    });
  const waitFor = (label, seconds = 25) => {
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until) {
      try {
        const at = centreOf(dump(), label);
        if (at) return at;
      } catch {
        // retry
      }
      sleep(1000);
    }
    return null;
  };
  // TalkBack's own "tap twice to activate": two quick taps on the control's centre.
  const doubleTap = (at) =>
    adb('shell', `input tap ${at[0]} ${at[1]}; input tap ${at[0]} ${at[1]}`);
  const tap = (at) => adb('shell', `input tap ${at[0]} ${at[1]}`);
  return { adb, dump, png, waitFor, doubleTap, tap };
}

const talkbackOn = (d) =>
  /talkback/i.test(d.adb('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services'));
/** The restore only ever touches these system screens (Settings, TalkBack, the permission prompt and the maker's overlays). */
export const SYSTEM_PACKAGES = [
  'com.android.settings',
  'com.google.android.marvin',
  'com.google.android.permissioncontroller',
  'com.android.permissioncontroller',
  'com.oplus',
  'com.coloros',
];
const has = (xml, label) => centreOf(xml, label, SYSTEM_PACKAGES) !== null;
const readTree = (d) => {
  try {
    return d.dump();
  } catch {
    return '';
  }
};

/**
 * TalkBack's own screens answer only to double taps once it is on, and it asks for its own notification permission each time its
 * tutorial ends: "Don't allow" is answered (the permission is off by default and stays off), the tutorial is left with Back.
 */
function settleTalkBackScreens(d) {
  for (let i = 0; i < 10; i += 1) {
    const xml = readTree(d);
    const deny = centreOf(xml, "Don't allow", SYSTEM_PACKAGES);
    if (deny) d.doubleTap(deny);
    else if (has(xml, 'Welcome to TalkBack')) d.adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    else return;
    sleep(2500);
  }
}

/** Switches TalkBack on through Settings > Accessibility > Vision, with plain taps (it is not on yet). */
export function turnTalkBackOn(d) {
  d.adb('shell', 'am', 'start', '-a', 'android.settings.ACCESSIBILITY_SETTINGS');
  for (const label of ['Vision', 'TalkBack']) {
    const at = d.waitFor(label, 15);
    if (!at) throw new Error(`Settings has no "${label}" row`);
    d.tap(at);
    sleep(2000);
  }
  const off = d.waitFor('Off', 10);
  if (!off) throw new Error('TalkBack screen has no Off switch');
  d.tap(off);
  sleep(5000);
  if (!talkbackOn(d)) throw new Error('TalkBack did not turn on');
  settleTalkBackScreens(d);
}

/**
 * Switches it off the way a TalkBack user does: Settings, Accessibility, Vision, TalkBack, double tap the switch, double tap Stop.
 * It reads the screen each time and does the one thing that screen needs, so it works from wherever the tour ended.
 */
export function turnTalkBackOff(d) {
  for (let i = 0; i < 14 && talkbackOn(d); i += 1) {
    const xml = readTree(d);
    const target =
      centreOf(xml, "Don't allow", SYSTEM_PACKAGES) ??
      (has(xml, 'Stop TalkBack?') ? centreOf(xml, 'Stop', SYSTEM_PACKAGES) : null) ??
      centreOf(xml, 'Turn off TalkBack', SYSTEM_PACKAGES) ??
      (has(xml, 'Remove animations') ? centreOf(xml, 'TalkBack', SYSTEM_PACKAGES) : null) ??
      (has(xml, 'Vision') ? centreOf(xml, 'Vision', SYSTEM_PACKAGES) : null) ??
      (has(xml, 'TalkBack') && has(xml, 'Settings') ? centreOf(xml, 'On', SYSTEM_PACKAGES) : null);
    if (target) d.doubleTap(target);
    else d.adb('shell', 'am', 'start', '-a', 'android.settings.ACCESSIBILITY_SETTINGS');
    sleep(3000);
  }
  return !talkbackOn(d);
}

const STAGES = [
  { name: 'Today', go: null, expect: 'Search' },
  { name: 'Train', go: ['Train'], expect: 'History' },
  { name: 'Food', go: ['Food'], expect: 'Analytics' },
  { name: 'Progress', go: ['Progress'], expect: 'Goals' },
  { name: 'Settings (from Today)', go: [/^Today/, 'Settings'], expect: 'Edit profile' },
];

/** The journey step: returns { problems, stages } and always puts TalkBack back off. */
export async function run({ serial, dir }) {
  const d = driver(serial);
  const problems = [];
  const stages = [];
  let wasOn = false;
  try {
    turnTalkBackOn(d);
    wasOn = true;
    // TalkBack's first start shows a tutorial over everything: leave it, then open the app.
    d.adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    sleep(1500);
    d.adb('shell', 'am', 'start', '-n', `${APP_ID}/com.fitlog.app.MainActivity`);
    for (const stage of STAGES) {
      const gos = stage.go === null ? [] : Array.isArray(stage.go) ? stage.go : [stage.go];
      let navigated = true;
      for (const label of gos) {
        const at = d.waitFor(label, 30);
        if (!at) {
          navigated = false;
          problems.push(`${stage.name}: no control named ${label} to double tap`);
          break;
        }
        // TalkBack activates what has its focus: touch the control first, then double tap.
        d.tap(at);
        sleep(900);
        d.doubleTap(at);
        sleep(3000);
      }
      const arrived = navigated ? d.waitFor(stage.expect, 30) : null;
      if (navigated && !arrived)
        problems.push(`${stage.name}: ${stage.expect} never showed after the double tap`);
      sleep(1500);
      const xml = d.dump();
      const file = `talkback-${stage.name.replace(/[^A-Za-z0-9]+/g, '-')}.png`;
      writeFileSync(join(dir, file), d.png());
      const nodes = describeNodes(xml);
      stages.push({
        name: stage.name,
        arrived: Boolean(arrived),
        file,
        controls: nodes.filter((n) => n.clickable).length,
        nodes,
      });
      const unnamed = unnamedControls(nodes);
      if (unnamed.length) problems.push(`${stage.name}: ${unnamed.length} controls have no name`);
    }
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  } finally {
    if (
      wasOn ||
      /talkback/i.test(
        d.adb('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services'),
      )
    ) {
      const off = turnTalkBackOff(d);
      if (!off)
        problems.push(
          `TalkBack is still on; ${TALKBACK} must be turned off by hand (Settings, Accessibility)`,
        );
    }
  }
  return { problems, stages };
}
