// QA-3.rest: the restore of a phone TalkBack was left on. TalkBack is no longer driven by any journey (owner decision 20 Dec 2026: skip
// TalkBack), so this module only switches it OFF the way a TalkBack user does it: Settings, Accessibility, Vision, TalkBack, double tap
// the switch, double tap Stop. The phone wrapper's restore (tools/device-settings.sh, tools/talkback-off.mjs) uses it.
import { execFileSync } from 'node:child_process';
import { parseTree } from '../a11y-tree.mjs';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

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
 * Switches it off the way a TalkBack user does: Settings, Accessibility, Vision, TalkBack, double tap the switch, double tap Stop.
 * It reads the screen each time and does the one thing that screen needs, so it works from wherever the tour ended.
 */
export function turnTalkBackOff(d) {
  for (let i = 0; i < 14 && talkbackOn(d); i += 1) {
    const xml = readTree(d);
    const target =
      centreOf(xml, /^Don['\u2019]t allow$/, SYSTEM_PACKAGES) ??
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
