import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { testOtps } from './auth-config.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';

// G13.test box 4: scans a built bundle for the local test numbers and the test code, which must never ship. The values come
// from supabase/config.toml. It reads an export directory, or an .apk (unpacked with the system `unzip` into a temporary
// directory that is removed afterwards). Strings in a Hermes bundle may be ASCII or UTF-16, so both are searched. A result
// line names the file and the kind, never the value.
//   node scripts/backend/scan-bundle.mjs <directory or .apk>

const digit = (byte) => byte >= 0x30 && byte <= 0x39;

/** Every place `needle` (as bytes) occurs in `buffer` with no digit just before or after it, at the given character width. */
function standalone(buffer, needle, width) {
  let from = 0;
  for (;;) {
    const at = buffer.indexOf(needle, from);
    if (at < 0) return false;
    const before = at - width >= 0 ? buffer[at - width] : 0;
    const beforeHigh = width === 2 && at - 1 >= 0 ? buffer[at - 1] : 0;
    const after = buffer[at + needle.length];
    const afterHigh = width === 2 ? buffer[at + needle.length + 1] : 0;
    const digitBefore = digit(before) && beforeHigh === 0;
    const digitAfter = after !== undefined && digit(after) && afterHigh === 0;
    if (!digitBefore && !digitAfter) return true;
    from = at + 1;
  }
}

function needlesOf(configText) {
  const entries = testOtps(configText).filter((entry) => entry.table === 'auth.sms.test_otp');
  const numbers = new Set(entries.flatMap((entry) => [entry.number, entry.number.slice(2)]));
  return { numbers: [...numbers], codes: [...new Set(entries.map((entry) => entry.code))] };
}
const found = (buffer, text) =>
  standalone(buffer, Buffer.from(text, 'latin1'), 1) ||
  standalone(buffer, Buffer.from(text, 'utf16le'), 2);

/** The kinds ('test number', 'test code') found in one buffer. */
export function scanBuffer(buffer, configText) {
  const { numbers, codes } = needlesOf(configText);
  const kinds = [];
  if (numbers.some((text) => found(buffer, text))) kinds.push('test number');
  if (codes.some((text) => found(buffer, text))) kinds.push('test code');
  return kinds;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const info = lstatSync(path);
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** `{ problems, files }`: one problem line per file and kind, and how many files were read (symlinks are not followed). */
export function scanDirectory(dir, configText) {
  const problems = [];
  let files = 0;
  for (const path of walk(dir)) {
    files += 1;
    for (const kind of scanBuffer(readFileSync(path), configText))
      problems.push(`${relative(dir, path)} holds the ${kind}`);
  }
  return { problems, files };
}

/** Returns the exit code: 0 clean, 1 a test number or code found, 2 usage. `io` may carry stdout, stderr and the config text. */
export function main(argv, io = {}) {
  const out = io.stdout ?? process.stdout;
  const err = io.stderr ?? process.stderr;
  const [target] = argv;
  if (!target) {
    err.write('usage: node scripts/backend/scan-bundle.mjs <export directory or .apk>\n');
    return 2;
  }
  const config = io.config ?? readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
  let dir = target;
  let temp;
  try {
    if (/\.apk$/i.test(target)) {
      temp = mkdtempSync(join(tmpdir(), 'fitlog-apk-scan-'));
      execFileSync('unzip', ['-q', '-o', target, '-d', temp], { stdio: 'ignore' });
      dir = temp;
    }
    const needles = needlesOf(config);
    if (!needles.numbers.length || !needles.codes.length) {
      err.write(
        'bundle scan refused: config.toml lists no test numbers, so the scan would prove nothing\n',
      );
      return 2;
    }
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      err.write(`bundle scan refused: ${target} is not a directory or an .apk that unpacked\n`);
      return 2;
    }
    const { problems, files } = scanDirectory(dir, config);
    if (!files) {
      err.write(`bundle scan refused: ${target} holds no files, so the scan would prove nothing\n`);
      return 2;
    }
    if (problems.length) {
      err.write(`bundle scan failed:\n${problems.map((line) => `  ${line}`).join('\n')}\n`);
      return 1;
    }
    out.write(
      `bundle scan ok: ${files} file(s) in ${target.split('/').pop()}, no test number and no test code\n`,
    );
    return 0;
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

if (invokedDirectly(import.meta.url)) process.exitCode = main(process.argv.slice(2));
