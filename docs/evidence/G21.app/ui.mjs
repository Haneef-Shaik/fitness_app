// G21.app evidence helper (copied from G17.app/ui.mjs): find a UI element on the phone f24d6dbc from a uiautomator dump, by text or content-desc.
//   node ui.mjs find "<text>" [--last]  prints "x y" of the centre of the first node whose text or content-desc
//                                  equals (or, with --contains, includes) the text; exits 1 if there is none
//   node ui.mjs texts             prints every non-empty text / content-desc on screen, one per line
// Only ever drives the phone f24d6dbc, and drive.sh calls it only while the journeys app has the focus.
import { execFileSync } from 'node:child_process';

const ADB = ['-s', 'f24d6dbc'];
function dump() {
  // A failed dump must not leave the previous tree to be read back as if it were current.
  execFileSync('adb', [...ADB, 'shell', 'rm', '-f', '/sdcard/ui.xml'], { stdio: 'ignore' });
  execFileSync('adb', [...ADB, 'shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], {
    stdio: 'ignore',
  });
  return execFileSync('adb', [...ADB, 'exec-out', 'cat', '/sdcard/ui.xml'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}
function nodes(xml) {
  return [...xml.matchAll(/<node [^>]*>/g)].map((m) => {
    const attr = (name) => new RegExp(`${name}="([^"]*)"`).exec(m[0])?.[1] ?? '';
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attr('bounds'));
    return {
      text: attr('text'),
      desc: attr('content-desc'),
      box: b ? b.slice(1).map(Number) : null,
    };
  });
}
const [cmd, ...rest] = process.argv.slice(2);
// The host can be heavily loaded and uiautomator then fails or returns a stale tree: try a few times.
function dumpWithRetry(attempts = 4) {
  for (let i = 1; ; i += 1) {
    try {
      const xml = dump();
      if (xml.includes('<node ')) return xml;
    } catch (error) {
      if (i === attempts) throw error;
    }
    if (i === attempts) return '';
    execFileSync('sleep', ['2']);
  }
}
const list = nodes(dumpWithRetry());
if (cmd === 'texts') {
  for (const n of list)
    for (const v of [n.text, n.desc]) if (v) console.log(v.replaceAll('\n', ' | '));
} else if (cmd === 'find') {
  const contains = rest.includes('--contains');
  const last = rest.includes('--last');
  const want = rest.filter((a) => !a.startsWith('--'))[0];
  const matches = list.filter(
    (n) => n.box && [n.text, n.desc].some((v) => (contains ? v.includes(want) : v === want)),
  );
  const hit = last ? matches.at(-1) : matches[0];
  if (!hit) process.exit(1);
  const [l, t, r, b] = hit.box;
  console.log(`${Math.round((l + r) / 2)} ${Math.round((t + b) / 2)}`);
} else {
  console.error('usage: ui.mjs find <text> [--contains] | texts');
  process.exit(2);
}
