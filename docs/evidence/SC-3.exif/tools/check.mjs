// SC-3 attempt 2: a device assertion. Reads the screen of emulator-5660 (uiautomator dump), checks every expectation and
// appends one PASS or FAIL line to journeys/run-a2.log with the text it actually saw. Exits 1 on any FAIL.
//   node check.mjs "<check name>" [--wait N] [has:<text>] [contains:<text>] [absent:<text>] [absent~:<text>]
//   has:      an element whose text or content-desc is exactly <text>
//   contains: an element whose text or content-desc contains <text> (the matching element is quoted)
//   absent:   no element is exactly <text>;  absent~: no element contains <text>
// Only ever reads emulator-5660.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// SC3_LOG names another log in journeys/ (attempt 3 writes run-a3.log): a bare file name ending .log, nothing else.
const LOG_NAME = process.env.SC3_LOG ?? 'run-a2.log';
if (!/^[A-Za-z0-9._-]+\.log$/.test(LOG_NAME) || LOG_NAME.startsWith('.'))
  throw new Error(`SC3_LOG must be a bare .log file name, not ${JSON.stringify(LOG_NAME)}`);
const LOG = join(dirname(fileURLToPath(import.meta.url)), '..', 'journeys', LOG_NAME);
const adb = (...a) =>
  execFileSync('adb', ['-s', 'emulator-5660', ...a], { encoding: 'utf8', maxBuffer: 1 << 25 });
function texts() {
  for (let i = 0; i < 4; i += 1) {
    try {
      adb('shell', 'rm', '-f', '/sdcard/ui.xml');
      adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
      const xml = adb('exec-out', 'cat', '/sdcard/ui.xml');
      if (xml.includes('<node ')) {
        const un = (v) =>
          v
            .replaceAll('&amp;', '&')
            .replaceAll('&lt;', '<')
            .replaceAll('&gt;', '>')
            .replaceAll('&quot;', '"')
            .replaceAll('&#10;', ' | ')
            .replaceAll('&apos;', "'");
        return [...xml.matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map((m) => un(m[1]));
      }
    } catch {}
    execFileSync('sleep', ['2']);
  }
  return [];
}
const [name, ...rest] = process.argv.slice(2);
let wait = 0;
const wants = [];
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i] === '--wait') wait = Number(rest[++i]);
  else {
    const at = rest[i].indexOf(':');
    wants.push({ kind: rest[i].slice(0, at), text: rest[i].slice(at + 1) });
  }
}
const judge = (seen) =>
  wants.map((w) => {
    const hit =
      w.kind === 'has' || w.kind === 'absent'
        ? seen.find((s) => s === w.text)
        : seen.find((s) => s.includes(w.text));
    const ok = w.kind.startsWith('absent') ? !hit : Boolean(hit);
    return { ...w, ok, hit };
  });
const until = Date.now() + wait * 1000;
let results;
let seen;
do {
  seen = texts();
  results = judge(seen);
  if (results.every((r) => r.ok)) break;
  if (Date.now() < until) execFileSync('sleep', ['1']);
} while (Date.now() < until);
const time = new Date().toTimeString().slice(0, 8);
const pass = results.every((r) => r.ok);
const detail = results
  .map((r) =>
    r.kind.startsWith('absent')
      ? `${r.ok ? 'absent' : 'PRESENT'} '${r.text}'${r.hit ? ` (saw '${r.hit}')` : ''}`
      : `${r.ok ? 'saw' : 'MISSING'} '${r.ok ? r.hit : r.text}'`,
  )
  .join('; ');
const line = `${time} ${pass ? 'PASS' : 'FAIL'} ${name}: ${detail}${pass ? '' : ` | screen: ${JSON.stringify(seen.slice(0, 60))}`}`;
appendFileSync(LOG, `${line}\n`);
console.log(line);
process.exit(pass ? 0 : 1);
