// SC-6 evidence driver for the settings journeys on emulator-5640 (AVD fitlog-sc6, made for SC-6) only. Adapted from
// docs/evidence/SC-5/tools/drive.mjs (which extends docs/evidence/MS-2/ui.mjs); the mail commands are dropped and
// `desc` (content-desc dump with roles) and `checked` are added for the accessibility checks.
//   node drive.mjs texts                         every text / content-desc on screen, one per line
//   node drive.mjs has "<text>" [--contains]     exit 0 if on screen, 1 if not
//   node drive.mjs wait "<text>" [seconds]       wait (default 20 s) until the text is on screen; exit 1 on timeout
//   node drive.mjs tap "<text>" [--contains] [--last]   (scrolls to find it)
//   node drive.mjs seek "<text>"                   exit 0 once the text is on screen, scrolling down to find it
//   node drive.mjs fill "<label>" "<value>"      tap the input whose label / content-desc is <label>, then type the value
//   node drive.mjs clear                         select-all and delete in the focused input
//   node drive.mjs back | hidekeys               press BACK (also hides the soft keyboard)
//   node drive.mjs shot <file.png>               screenshot (1080 x 2400)
//   node drive.mjs scroll [up|down]
//   node drive.mjs nodes                        every node with text, content-desc, class and checked/clickable/enabled flags (JSON lines)
//   node drive.mjs action "<label>" [--last]    scroll down until a clickable control labelled <label> (its content-desc is the
//                                                label, or starts with "<label>, " or "<label> · ") is on screen; print it as JSON
//   node drive.mjs tap ... --show                also print the node that was tapped (JSON)
// Only ever drives emulator-5640.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const ADB = ['-s', 'emulator-5640'];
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
      checked: attr('checked'),
      checkable: attr('checkable'),
      clickable: attr('clickable'),
      focusable: attr('focusable'),
      enabled: attr('enabled'),
      box: b ? b.slice(1).map(Number) : null,
    };
  });
}
const centre = ({ box: [l, t, r, b] }) => [Math.round((l + r) / 2), Math.round((t + b) / 2)];
const matches = (n, want, contains) =>
  n.box && [n.text, n.desc].some((v) => (contains ? v.includes(want) : v === want));
const tapAt = ([x, y]) => adb('shell', 'input', 'tap', String(x), String(y));
const sleep = (s) => execFileSync('sleep', [String(s)]);
const swipe = (down) => {
  adb('shell', 'input', 'swipe', '540', down ? '1700' : '700', '540', down ? '900' : '1500', '300');
  sleep(1);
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
} else if (cmd === 'seek') {
  // Like has, but scrolls down (up to 12 times) to bring content below the fold into view.
  for (let i = 0; i < 13; i += 1) {
    if (nodes().some((n) => matches(n, args[0], true))) process.exit(0);
    swipe(true);
  }
  process.exit(1);
} else if (cmd === 'tap') {
  // Not on screen: scroll down (up to 10 times), then up (up to 14 times), looking for it (long screens at 200% text).
  // Only a node clearly inside the screen counts: one clipped at the bottom edge sits under the navigation bar, where
  // a tap opens nothing (seen at 200% text). The phone is 1080 x 2400; the bar starts near 2337.
  const tappable = (n) => n.box[3] - n.box[1] > 8 && n.box[1] > 100 && n.box[3] < 2300;
  const pick = () => {
    const hits = nodes().filter((n) => matches(n, args[0], contains) && tappable(n));
    return flags.includes('--last') ? hits.at(-1) : hits[0];
  };
  let hit = pick();
  for (let i = 0; !hit && i < 24; i += 1) {
    swipe(i < 10);
    hit = pick();
  }
  if (!hit) {
    console.error(`not on screen: ${args[0]}`);
    process.exit(1);
  }
  tapAt(centre(hit));
  if (flags.includes('--show')) console.log(JSON.stringify(hit));
} else if (cmd === 'action') {
  // A control a person (or TalkBack) can act on: a clickable node whose own label is the given one.
  const control = (n) =>
    n.box &&
    n.clickable === 'true' &&
    (n.desc === args[0] || n.desc.startsWith(`${args[0]}, `) || n.desc.startsWith(`${args[0]} · `));
  for (let i = 0; i < 13; i += 1) {
    const hits = nodes().filter(control);
    const hit = flags.includes('--last') ? hits.at(-1) : hits[0];
    if (hit) {
      console.log(JSON.stringify(hit));
      process.exit(0);
    }
    swipe(true);
  }
  process.exit(1);
} else if (cmd === 'fill') {
  sleep(2); // let a keyboard that just opened or closed finish moving the layout before the positions are read
  const list = nodes();
  const inputs = list.filter((n) => n.cls === 'android.widget.EditText' && n.box);
  // The input is found by its own label or content-desc; failing that, the first input below a text node with the label.
  let target = inputs.find((n) => n.desc === args[0] || n.desc.startsWith(`${args[0]}`));
  if (!target) {
    const label = list.find(
      (n) => matches(n, args[0], false) && n.cls !== 'android.widget.EditText',
    );
    if (label)
      target = inputs
        .filter((n) => n.box[1] >= label.box[1])
        .sort((a, b) => a.box[1] - b.box[1])[0];
  }
  if (!target) {
    console.error(`no input labelled: ${args[0]}`);
    process.exit(1);
  }
  tapAt(centre(target));
  sleep(1);
  adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END');
  for (let i = 0; i < 40; i += 1) adb('shell', 'input', 'keyevent', 'KEYCODE_DEL');
  const text = args[1].replaceAll(' ', '%s').replaceAll("'", "'\\''");
  adb('shell', 'input', 'text', `'${text}'`);
} else if (cmd === 'clear') {
  for (let i = 0; i < 40; i += 1) adb('shell', 'input', 'keyevent', 'KEYCODE_DEL');
} else if (cmd === 'back' || cmd === 'hidekeys') {
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
} else if (cmd === 'shot') {
  writeFileSync(
    args[0],
    execFileSync('adb', [...ADB, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }),
  );
} else if (cmd === 'scroll') {
  const down = args[0] !== 'up';
  adb('shell', 'input', 'swipe', '540', down ? '1800' : '600', '540', down ? '600' : '1800', '300');
} else if (cmd === 'nodes') {
  for (const n of nodes()) if (n.text || n.desc) console.log(JSON.stringify(n));
} else {
  console.error('usage: see the header of drive.mjs');
  process.exit(2);
}
