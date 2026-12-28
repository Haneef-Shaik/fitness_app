import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../journeys/apk-check.mjs';
import { stagingBuildEnv } from './build-apk.mjs';
import { parseEnvText, readNamed } from './env-file.mjs';

// The Android bundle for Play's internal testing track, pointed at STAGING until production exists (PL-4, PL-7). Its Play
// package name is PLAY_APP_ID: com.fitlog.app was already taken on Google Play (24 Dec 2026), and the name can never change. It is built unsigned, then signed with the upload key when .env.ops names one.
//   node scripts/staging/build-aab.mjs --out <dir> --env-file apps/mobile/.env.staging --version-code <n> [--sign-env .env.ops]
//   node scripts/staging/build-aab.mjs --sign <unsigned.aab> --sign-env .env.ops
// JAVA_HOME and ANDROID_HOME must be set. Play refuses a version code it has seen, so raise it for every upload.

const APP_ID_LINE = "applicationId 'com.fitlog.app'\n";
export const PLAY_APP_ID = 'com.haneefshaik.fitlog';
const PACKAGER_LINE = '// extraPackagerArgs = []';
const VERSION_LINE = /versionCode 1\n/;
const RELEASE_SIGNING =
  /(\brelease \{\n(?:[ \t]*\/\/.*\n)*)[ \t]*signingConfig signingConfigs\.debug\n/;
// R8 (plugins/with-code-shrinking.js): the property the template reads and the line that uses it.
const SHRINK_LINES = [
  "findProperty('android.enableMinifyInReleaseBuilds')",
  'minifyEnabled enableMinifyInReleaseBuilds\n',
];
const MAX_VERSION_CODE = 2100000000;
const ABIS = 'arm64-v8a,armeabi-v7a,x86_64';
const GOOGLE = 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID';
export const PUBLIC_NAMES = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_SENTRY_DSN',
  GOOGLE,
];
/** Where the testers' problem reports go (docs/operations/BUG-LOOP.md). A build without it has no report button. */
export const REPORT_URL = 'EXPO_PUBLIC_REPORT_URL';
const REPORT_ADDRESS = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const SIGN_NAMES = [
  'ANDROID_UPLOAD_KEYSTORE_PATH',
  'ANDROID_UPLOAD_KEY_ALIAS',
  'ANDROID_UPLOAD_KEYSTORE_PASSWORD',
];
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MOBILE = join(REPO_ROOT, 'apps/mobile');
/** Read by app.config.ts. The file is git-ignored; the owner downloads it from Firebase. */
const GOOGLE_SERVICES = 'GOOGLE_SERVICES_FILE';
const PUSH_FILE = join(MOBILE, 'google-services.json');

/** The generated app/build.gradle with the version code set and the release build left unsigned. */
export function patchBundleGradle(text, versionCode) {
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > MAX_VERSION_CODE)
    throw new Error(`the version code must be a whole number from 1 to ${MAX_VERSION_CODE}`);
  for (const needle of [APP_ID_LINE, PACKAGER_LINE]) {
    if (text.split(needle).length !== 2)
      throw new Error(`The generated build.gradle must hold ${needle.trim()} exactly once`);
  }
  if (!VERSION_LINE.test(text)) throw new Error('The generated build.gradle has no versionCode 1');
  if (!RELEASE_SIGNING.test(text))
    throw new Error('The generated build.gradle has no release signing line where expected');
  if (!SHRINK_LINES.every((line) => text.includes(line)))
    throw new Error(
      'The generated build.gradle no longer takes the R8 setting; it would not be shrunk',
    );
  return text
    .replace(APP_ID_LINE, `applicationId '${PLAY_APP_ID}'\n`)
    .replace(VERSION_LINE, `versionCode ${versionCode}\n`)
    .replace(RELEASE_SIGNING, '$1')
    .replace(PACKAGER_LINE, 'extraPackagerArgs = ["--reset-cache"]');
}

/**
 * The staging build environment plus the public Google marker, without which the app hides the Google button, and the report
 * address, the build name and the Firebase file (pushFile) when there are any.
 */
export function bundleBuildEnv(base, values, buildId = '', push = null) {
  if (!values[GOOGLE]) throw new Error(`the tester build needs ${GOOGLE}`);
  const report = values[REPORT_URL];
  if (report && !REPORT_ADDRESS.test(report))
    throw new Error(
      `${REPORT_URL} must be an Apps Script web app address (https://script.google.com/macros/s/.../exec)`,
    );
  const { [GOOGLE_SERVICES]: _inherited, ...clean } = stagingBuildEnv(base, values);
  return {
    ...clean,
    [GOOGLE]: values[GOOGLE],
    ...(report ? { [REPORT_URL]: report } : {}),
    ...(buildId ? { EXPO_PUBLIC_BUILD_ID: buildId } : {}),
    ...(push ? { EXPO_PUBLIC_PUSH_ENABLED: '1', [GOOGLE_SERVICES]: push } : {}),
  };
}

/** Said at the end of a build, because a bundle without the button looks the same until a tester opens it. */
export const reportLine = (values) =>
  values[REPORT_URL]
    ? 'report button: ON'
    : `report button: OFF, because ${REPORT_URL} is not set (docs/operations/BUG-LOOP.md)`;

/**
 * The Firebase file that lets a phone receive push messages, or null when the owner has not added one. A file made for another
 * app would build and then never receive anything, so it stops the build.
 */
export function pushFile(path = PUSH_FILE, read = (file) => readFileSync(file, 'utf8')) {
  let text;
  try {
    text = read(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let clients;
  try {
    clients = JSON.parse(text).client ?? [];
  } catch {
    throw new Error(`${path} is not a google-services.json file from Firebase`);
  }
  const names = clients.map((entry) => entry.client_info?.android_client_info?.package_name);
  if (!names.includes(PLAY_APP_ID))
    throw new Error(`${path} must come from a Firebase Android app named ${PLAY_APP_ID}`);
  return path;
}

export const pushLine = (path) =>
  path
    ? 'push messages: ON'
    : 'push messages: OFF, because apps/mobile/google-services.json is missing (docs/operations/PUSH-MESSAGES.md)';

/** jarsigner's arguments. The password stays in the environment, never on the command line. */
export function signArgs(values, input, output) {
  const missing = SIGN_NAMES.filter((name) => !values[name]);
  if (missing.length) throw new Error(`signing needs ${missing.join(', ')}`);
  return [
    '-keystore',
    values.ANDROID_UPLOAD_KEYSTORE_PATH,
    '-storepass:env',
    'ANDROID_UPLOAD_KEYSTORE_PASSWORD',
    '-sigalg',
    'SHA256withRSA',
    '-digestalg',
    'SHA-256',
    '-signedjar',
    output,
    input,
    values.ANDROID_UPLOAD_KEY_ALIAS,
  ];
}

function step(command, args, options) {
  const run = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (run.status !== 0)
    throw new Error(`${command} ${args[0]} failed (${run.error?.message ?? `exit ${run.status}`})`);
}

/** Signs with the three ANDROID_UPLOAD_ values given; no other value reaches jarsigner. */
export function signBundle(input, all, env = process.env) {
  if (!env.JAVA_HOME) throw new Error('JAVA_HOME must be set to sign');
  const values = Object.fromEntries(SIGN_NAMES.map((name) => [name, all[name]]));
  const output = input.replace(/-unsigned\.aab$/, '.aab');
  if (output === input) throw new Error('the bundle to sign must end in -unsigned.aab');
  step(join(env.JAVA_HOME, 'bin/jarsigner'), signArgs(values, input, output), {
    env: { PATH: env.PATH, HOME: env.HOME, ...values },
  });
  return output;
}

export const sign = (input, signEnvFile, env = process.env) =>
  signBundle(input, readNamed(signEnvFile, SIGN_NAMES), env);

export function build({ out, values, versionCode, env = process.env }) {
  if (!env.JAVA_HOME || !env.ANDROID_HOME)
    throw new Error('JAVA_HOME and ANDROID_HOME must be set for a local Android build');
  const git = (...args) =>
    spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).stdout.trim();
  const commit = git('rev-parse', 'HEAD');
  const push = pushFile();
  const buildId = `${versionCode}-${commit.slice(0, 8)}`;
  const buildEnvironment = bundleBuildEnv(env, values, buildId, push);
  const dirty = git('status', '--porcelain', '--', 'apps/mobile', 'packages') !== '';
  const packageJson = join(MOBILE, 'package.json');
  const original = readFileSync(packageJson);
  try {
    step('pnpm', ['exec', 'expo', 'prebuild', '--platform', 'android', '--no-install', '--clean'], {
      cwd: MOBILE,
      env: buildEnvironment,
    });
  } finally {
    writeFileSync(packageJson, original);
  }
  const gradleFile = join(MOBILE, 'android/app/build.gradle');
  writeFileSync(gradleFile, patchBundleGradle(readFileSync(gradleFile, 'utf8'), versionCode));
  step('./gradlew', ['bundleRelease', `-PreactNativeArchitectures=${ABIS}`], {
    cwd: join(MOBILE, 'android'),
    env: buildEnvironment,
  });
  mkdirSync(resolve(out), { recursive: true });
  const aab = join(resolve(out), `fitlog-testing-${versionCode}-unsigned.aab`);
  copyFileSync(join(MOBILE, 'android/app/build/outputs/bundle/release/app-release.aab'), aab);
  const meta = { aab, bytes: statSync(aab).size, sha256: sha256(aab), commit, dirty, versionCode };
  writeFileSync(`${aab}.json`, `${JSON.stringify(meta, null, 2)}\n`);
  return { ...meta, push };
}

const option = (argv, name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);

export function main(argv) {
  const signEnv = option(argv, '--sign-env');
  const toSign = option(argv, '--sign');
  if (toSign && signEnv) return `signed ${sign(resolve(toSign), signEnv)}`;
  const out = option(argv, '--out');
  const file = option(argv, '--env-file');
  if (!out || !file) throw new Error('usage: see the header of scripts/staging/build-aab.mjs');
  const values = {
    ...readNamed(file, PUBLIC_NAMES),
    [REPORT_URL]: parseEnvText(readFileSync(file, 'utf8'))[REPORT_URL],
  };
  const meta = build({
    out,
    values,
    versionCode: Number(option(argv, '--version-code')),
  });
  const built = `built ${meta.aab} (${meta.bytes} bytes) from ${meta.commit}\n${reportLine(values)}\n${pushLine(meta.push)}`;
  return signEnv ? `${built}\nsigned ${sign(meta.aab, signEnv)}` : built;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(`${main(process.argv.slice(2))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
