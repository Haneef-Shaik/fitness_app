// SC-5 evidence driver for the journeys on emulator-5820 (AVD fitlog-sc5s) only. Extends docs/evidence/MS-2/ui.mjs.
//   node drive.mjs texts                         every text / content-desc on screen, one per line
//   node drive.mjs has "<text>" [--contains]     exit 0 if on screen, 1 if not
//   node drive.mjs wait "<text>" [seconds]       wait (default 20 s) until the text is on screen; exit 1 on timeout
//   node drive.mjs tap "<text>" [--contains] [--last]
//   node drive.mjs fill "<label>" "<value>"      tap the input whose label / content-desc is <label>, then type the value
//   node drive.mjs clear                         select-all and delete in the focused input
//   node drive.mjs back | hidekeys               press BACK (also hides the soft keyboard)
//   node drive.mjs shot <file.png>               screenshot (1080 x 2400)
//   node drive.mjs scroll [up|down]
//   node drive.mjs inbox <full email address> [subject-substring]    print the newest local-inbox link (no mail leaves the machine)
//   node drive.mjs open-mail-link "<link from inbox>"   follow the mail link on the replay and open its app deep link on the phone
// Only ever drives emulator-5820. The local inbox is the SC-5.staff replay's Mailpit (http://127.0.0.1:62024).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const ADB = ['-s', 'emulator-5820'];
const INBOX = 'http://127.0.0.1:62024';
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
} else if (cmd === 'inbox') {
  // Mailpit (the replay's local mail catcher): the newest message to the address, and the link or code inside it.
  const [address, subject = ''] = args;
  const found = await (
    await fetch(`${INBOX}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`)
  ).json();
  const wanted = (found.messages ?? []).filter((m) => (m.Subject ?? '').includes(subject))[0];
  if (!wanted) {
    console.error('no such mail');
    process.exit(1);
  }
  const mail = await (await fetch(`${INBOX}/api/v1/message/${wanted.ID}`)).json();
  const body = `${mail.Text ?? ''}\n${mail.HTML ?? ''}`;
  const link = /https?:\/\/[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]*/.exec(body)?.[0];
  const code = /\b(\d{6})\b/.exec(mail.Text ?? '')?.[1];
  console.log(
    JSON.stringify({
      subject: wanted.Subject,
      link: link?.replaceAll('&amp;', '&') ?? null,
      code: code ?? null,
    }),
  );
} else if (cmd === 'open-mail-link') {
  // What tapping the link in the mail does on the phone: the local auth server answers 303 to fitlog:///auth/callback?code=...,
  // and the phone opens that deep link in the app. Only the replay's own URL (127.0.0.1:56921) is accepted.
  const reply = await fetch(args[0], { redirect: 'manual' });
  const target = reply.headers.get('location') ?? '';
  if (
    !args[0].startsWith('http://127.0.0.1:56921/auth/v1/verify') ||
    !target.startsWith('fitlog://')
  ) {
    console.error(`unexpected link or redirect: ${reply.status}`);
    process.exit(1);
  }
  adb(
    'shell',
    'am',
    'start',
    '-a',
    'android.intent.action.VIEW',
    '-d',
    `'${target}'`,
    'com.fitlog.app',
  );
} else {
  console.error('usage: see the header of drive.mjs');
  process.exit(2);
}
