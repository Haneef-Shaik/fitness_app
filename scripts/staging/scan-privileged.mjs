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
import { fileURLToPath } from 'node:url';
import { readNamed } from './env-file.mjs';

// PL-2 box 3: scans a built bundle (an export directory, or an .apk unpacked with the system `unzip`) for a privileged key:
//   - a Supabase secret key (`sb_secret_` and its issued shape; the bare prefix is not one, supabase-js holds it to refuse a key);
//   - a legacy token whose payload names the service role (decoded, so an anon token passes), and the base64 form of the
//     claim `"role":"service_role"` at all three alignments, in case the token is cut up or re-encoded;
//   - any named operator value (--known-env NAME), found by value. Values come from the environment or from named keys of
//     a git-ignored env file (--env-file), and are never printed.
// Hermes strings may be ASCII or UTF-16, so both are searched. A result line names the file and the kind, never the value.
//   node scripts/staging/scan-privileged.mjs <directory or .apk> [--env-file <file>] [--known-env NAME[,NAME]]

const MIN_KNOWN = 8;
const CLAIM = '"role":"service_role"';
/**
 * A secret key as issued: the prefix, 22 letters or digits, an underscore and 8 more (read off the staging project's own key).
 * The bare prefix is not a key: supabase-js holds it to refuse one, and Hermes lays its string table out with no separators,
 * so `sb_secret_` is followed by whatever string comes next. The by-value check (--known-env, scan-staging-bundle.mjs) catches
 * the project's real key whatever shape Supabase gives later keys.
 */
const SECRET_KEY = /sb_secret_[A-Za-z0-9]{22}_[A-Za-z0-9]{8}/;
const TOKEN = /eyJ[A-Za-z0-9_-]{6,}\.([A-Za-z0-9_-]{6,})\.[A-Za-z0-9_-]{6,}/g;

/** The `role` claim of a three-part token, or null when the middle part is not a JSON object with a string role. */
export function jwtRole(token) {
  const payload = String(token).split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return claims && typeof claims.role === 'string' ? claims.role : null;
  } catch {
    return null;
  }
}

/**
 * The stretches of `needle`'s base64 (standard and URL alphabets) that do not depend on the bytes around it, one per
 * alignment (the needle starting at byte 0, 1 or 2 of a three-byte group).
 */
export function base64Fragments(needle) {
  const fragments = [];
  for (const shift of [0, 1, 2]) {
    const bytes = Buffer.concat([Buffer.alloc(shift), Buffer.from(needle)]);
    const first = Math.ceil((shift * 8) / 6);
    const last = Math.floor((bytes.length * 8) / 6);
    for (const alphabet of ['base64', 'base64url']) {
      fragments.push(bytes.toString(alphabet).replace(/=+$/, '').slice(first, last));
    }
  }
  return [...new Set(fragments)];
}
const FRAGMENTS = base64Fragments(CLAIM);

const texts = (buffer) => [
  buffer.toString('latin1'),
  buffer.toString('utf16le'),
  buffer.subarray(1).toString('utf16le'),
];

/** The kinds of privileged key found in one buffer: 'secret key', 'service-role token', 'known operator secret'. */
export function scanBuffer(buffer, { known = [] } = {}) {
  for (const value of known) {
    if (String(value).length < MIN_KNOWN)
      throw new Error(`a known value is too short to scan for (under ${MIN_KNOWN} characters)`);
  }
  const kinds = [];
  const views = texts(buffer);
  if (views.some((text) => SECRET_KEY.test(text))) kinds.push('secret key');
  const serviceToken = views.some((text) =>
    [...text.matchAll(TOKEN)].some((match) => jwtRole(match[0]) === 'service_role'),
  );
  if (serviceToken || views.some((text) => FRAGMENTS.some((fragment) => text.includes(fragment))))
    kinds.push('service-role token');
  if (known.some((value) => views.some((text) => text.includes(value))))
    kinds.push('known operator secret');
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

/** `{ problems, files }`: one line per file and kind, and how many files were read (links are not followed). */
export function scanDirectory(dir, options = {}) {
  const problems = [];
  let files = 0;
  for (const path of walk(dir)) {
    files += 1;
    for (const kind of scanBuffer(readFileSync(path), options))
      problems.push(`${relative(dir, path)} holds a ${kind}`);
  }
  return { problems, files };
}

function option(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

function knownValues(argv, env) {
  const names = (option(argv, '--known-env') ?? '').split(',').filter(Boolean);
  const file = option(argv, '--env-file');
  if (file) return Object.values(readNamed(file, names));
  const missing = names.filter((name) => !env[name]);
  if (missing.length)
    throw new Error(`${missing.join(', ')} is not set, so the scan could not look for it`);
  return names.map((name) => env[name]);
}

/**
 * Returns the exit code: 0 clean, 1 a privileged key found, 2 usage or a scan that could prove nothing. `io.extraKnown` adds
 * values to look for by value (scan-staging-bundle.mjs passes the staging project's own keys, fetched into memory).
 */
export function main(argv, io = {}) {
  const out = io.stdout ?? process.stdout;
  const err = io.stderr ?? process.stderr;
  const env = io.env ?? process.env;
  const target = argv.find(
    (arg, i) => !arg.startsWith('--') && !['--env-file', '--known-env'].includes(argv[i - 1]),
  );
  if (!target) {
    err.write(
      'usage: node scripts/staging/scan-privileged.mjs <export directory or .apk> [--env-file <file>] [--known-env NAME[,NAME]]\n',
    );
    return 2;
  }
  let dir = target;
  let temp;
  try {
    const known = [...knownValues(argv, env), ...(io.extraKnown ?? [])];
    if (/\.apk$/i.test(target)) {
      temp = mkdtempSync(join(tmpdir(), 'fitlog-apk-priv-'));
      execFileSync('unzip', ['-q', '-o', target, '-d', temp], { stdio: 'ignore' });
      dir = temp;
    }
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      err.write(
        `privileged-key scan refused: ${target} is not a directory or an .apk that unpacked\n`,
      );
      return 2;
    }
    const { problems, files } = scanDirectory(dir, { known });
    if (!files) {
      err.write(
        `privileged-key scan refused: ${target} holds no files, so the scan would prove nothing\n`,
      );
      return 2;
    }
    if (problems.length) {
      err.write(`privileged-key scan failed:\n${problems.map((line) => `  ${line}`).join('\n')}\n`);
      return 1;
    }
    out.write(
      `privileged-key scan ok: ${files} file(s) in ${target.split('/').pop()}, no secret key, no service-role token${known.length ? `, and none of ${known.length} named operator value(s)` : ''}\n`,
    );
    return 0;
  } catch (error) {
    err.write(`privileged-key scan refused: ${error.message}\n`);
    return 2;
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
