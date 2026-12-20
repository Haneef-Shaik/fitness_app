// QA-3.rest box 2, daylight contrast on a screen the phone's own view-tree dump cannot read: the live logger keeps ticking, so `uiautomator
// dump` never finds it idle. Maestro reads the same screen with its own instrumentation, so this step takes a screenshot, takes Maestro's
// hierarchy, turns it into the dump's shape and measures it with the same code as every other screen (text at WCAG AA, controls' edges at 3:1).
// The journey must have left the app on the screen to measure.
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { APP_ID } from '../config.mjs';
import { measureScreen, sameScreen } from '../contrast.mjs';

const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

/** Maestro's `hierarchy` JSON (possibly after a few log lines) as the XML shape of `uiautomator dump`. */
export function hierarchyToXml(output) {
  // Log lines may come before or after the tree, and may hold braces: the tree is the first `{` that starts a parsable object.
  const end = output.lastIndexOf('}');
  let root = null;
  for (
    let at = output.indexOf('{');
    at >= 0 && at < end && !root;
    at = output.indexOf('{', at + 1)
  ) {
    try {
      root = JSON.parse(output.slice(at, end + 1));
    } catch {
      root = null;
    }
  }
  if (!root) throw new Error('maestro hierarchy printed no tree');
  const node = (n) => {
    const a = n.attributes ?? {};
    const text = a.text || a.hintText || '';
    return (
      `<node text="${esc(text)}" content-desc="${esc(a.accessibilityText)}" class="${esc(a.class)}" package="${APP_ID}" ` +
      `clickable="${a.clickable === 'true' || a.clickable === true}" bounds="${esc(a.bounds)}">` +
      `${(n.children ?? []).map(node).join('')}</node>`
    );
  };
  return `<?xml version="1.0"?><hierarchy rotation="0">${node(root)}</hierarchy>`;
}

function maestroHierarchy(serial) {
  const java = process.env.JAVA_HOME ?? '/opt/homebrew/opt/openjdk@17';
  const env = {
    ...process.env,
    JAVA_HOME: java,
    PATH: `${join(java, 'bin')}:${process.env.PATH}`,
    MAESTRO_CLI_NO_ANALYTICS: '1',
    MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
  };
  const command = join(homedir(), '.maestro/bin/maestro');
  return new Promise((done, fail) => {
    // Not blocking: the fault proxy is served by the journey's own process.
    const child = spawn(command, ['--device', serial, 'hierarchy'], { env });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', () => undefined);
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000);
    child.on('error', fail);
    child.on('close', (status) => {
      clearTimeout(timer);
      status === 0 ? done(out) : fail(new Error(`maestro hierarchy exited ${status}`));
    });
  });
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const screenshot = (serial) =>
  execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    maxBuffer: 64 * 1024 * 1024,
  });

export async function run({ serial, dir, args = {}, deps = {} }) {
  const name = args.name ?? 'Screen';
  const take = deps.screenshot ?? screenshot;
  const read = deps.hierarchy ?? maestroHierarchy;
  const problems = [];
  let shot;
  let xml;
  let settled = false;
  for (let attempt = 1; attempt <= 5 && !settled; attempt += 1) {
    shot = take(serial);
    xml = hierarchyToXml(await read(serial));
    settled = sameScreen(take(serial), shot);
    if (!settled) await (deps.pause ?? sleep)(1000);
  }
  const measured = measureScreen(name, shot, xml, { density: args.density ?? 3 });
  const file = `contrast-${name.replace(/[^A-Za-z0-9]+/g, '-')}.png`;
  writeFileSync(join(dir, file), shot);
  // The picture and the hierarchy must show the same screen, or the boxes sit on the wrong pixels: a screen that never settles fails.
  if (!settled) problems.push(`${name}: the screen kept changing; no steady capture`);
  problems.push(...measured.problems);
  return { stages: [{ ...measured, file, settled, source: 'maestro hierarchy' }], problems };
}
