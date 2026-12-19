// QA-3.rest: double tap on a view-tree label on f24d6dbc only: TalkBack activates the focused item on a double tap
import { execFileSync } from 'node:child_process';
const adb = (...a) =>
  execFileSync('adb', ['-s', 'f24d6dbc', ...a], { encoding: 'utf8', maxBuffer: 1 << 26 });
adb('shell', 'rm', '-f', '/sdcard/ui.xml');
adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
const xml = adb('exec-out', 'cat', '/sdcard/ui.xml');
const want = process.argv[2];
for (const m of xml.matchAll(/<node [^>]*>/g)) {
  const t = / text="([^"]*)"/.exec(m[0])?.[1] ?? '';
  const d = /content-desc="([^"]*)"/.exec(m[0])?.[1] ?? '';
  if (t === want || d === want) {
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(m[0]);
    const x = Math.round((+b[1] + +b[3]) / 2),
      y = Math.round((+b[2] + +b[4]) / 2);
    adb('shell', `input tap ${x} ${y}; input tap ${x} ${y}`);
    console.log('double-tapped', want, x, y);
    process.exit(0);
  }
}
console.log('not found', want);
process.exit(1);
