import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../journeys/apk-check.mjs';
import { readNamed } from './env-file.mjs';

// PL-2 box 2: builds the STAGING Android release APK on the owner's Mac: `expo prebuild`, then `gradlew assembleRelease`.
// It has its own application id, so installing it never replaces the real app (com.fitlog.app), the bench build or the
// journeys build, and `pm clear` is never needed (reinstall). The bundle gets the staging project's URL and publishable key,
// the Sentry DSN and the environment name `staging`, and nothing else from EXPO_PUBLIC_ (so no Google client and no QA mode):
// the values are read by name from a git-ignored env file, never the whole file. No operator credential reaches the build.
//   node scripts/staging/build-apk.mjs --out <dir> --env-file <apps/mobile/.env.staging> [--test-event] [--abi arm64-v8a]
// JAVA_HOME and ANDROID_HOME must be set. A build with --test-event sends one monitoring test event at start-up.

export const STAGING_APP_ID = 'com.fitlog.app.staging';
const REAL_ID_LINE = "applicationId 'com.fitlog.app'";
const PACKAGER_LINE = '// extraPackagerArgs = []';
const PUBLIC_NAMES = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_SENTRY_DSN',
];
const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'];
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MOBILE = join(REPO_ROOT, 'apps/mobile');

const once = (text, needle, what) => {
  const count = text.split(needle).length - 1;
  if (count === 0) throw new Error(`The generated build.gradle has no ${what}; refusing to build`);
  if (count > 1) throw new Error(`The generated build.gradle must hold ${what} exactly once`);
};

/** The generated app/build.gradle with the staging application id and a cold Metro cache. */
export function patchGradle(text) {
  once(text, REAL_ID_LINE, REAL_ID_LINE);
  once(text, PACKAGER_LINE, 'extraPackagerArgs line');
  return text
    .replace(REAL_ID_LINE, `applicationId '${STAGING_APP_ID}'`)
    .replace(PACKAGER_LINE, 'extraPackagerArgs = ["--reset-cache"]');
}

/** The build environment: the caller's without any EXPO_PUBLIC_ value or operator credential, plus the checked public values. */
export function stagingBuildEnv(base, values, { testEvent = false } = {}) {
  const missing = PUBLIC_NAMES.filter((name) => !values[name]);
  if (missing.length) throw new Error(`the staging build needs ${missing.join(', ')}`);
  const url = values.EXPO_PUBLIC_SUPABASE_URL;
  if (!/^https:\/\//.test(url))
    throw new Error('EXPO_PUBLIC_SUPABASE_URL must be an https address, never a local one');
  if (!/^https:\/\/[a-z]{20}\.supabase\.co\/?$/.test(url))
    throw new Error(
      'EXPO_PUBLIC_SUPABASE_URL must be a hosted project address (<ref>.supabase.co)',
    );
  if (!/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(values.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY)) {
    throw new Error('the staging build takes a publishable key (sb_publishable_...) only');
  }
  if (
    !/^https:\/\/[A-Za-z0-9]+@[A-Za-z0-9.-]+\.sentry\.io\/\d+$/.test(values.EXPO_PUBLIC_SENTRY_DSN)
  ) {
    throw new Error('EXPO_PUBLIC_SENTRY_DSN must be a Sentry https address');
  }
  const kept = Object.fromEntries(
    Object.entries(base).filter(
      ([name]) =>
        !name.startsWith('EXPO_PUBLIC_') &&
        !/^(SUPABASE_|SENTRY_AUTH|EXPO_TOKEN|AI_|SMTP_)/.test(name),
    ),
  );
  return {
    ...kept,
    ...Object.fromEntries(PUBLIC_NAMES.map((name) => [name, values[name]])),
    EXPO_PUBLIC_APP_ENV: 'staging',
    ...(testEvent ? { EXPO_PUBLIC_SENTRY_TEST_EVENT: '1' } : {}),
    NODE_ENV: 'production',
    // Expo would otherwise load apps/mobile/.env* files and bring other EXPO_PUBLIC_ values back into the bundle.
    EXPO_NO_DOTENV: '1',
    // Source maps are not uploaded from a local build; the Sentry gradle step is skipped.
    SENTRY_DISABLE_AUTO_UPLOAD: 'true',
  };
}

function step(command, args, options) {
  const run = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (run.status !== 0)
    throw new Error(`${command} ${args[0]} failed (${run.error?.message ?? `exit ${run.status}`})`);
}

export function build({ out, values, abi = 'arm64-v8a', testEvent = false, env = process.env }) {
  if (!ABIS.includes(abi)) throw new Error(`Unknown ABI ${abi}; use one of ${ABIS.join(', ')}`);
  if (!env.JAVA_HOME || !env.ANDROID_HOME)
    throw new Error('JAVA_HOME and ANDROID_HOME must be set for a local Android build');
  const buildEnvironment = stagingBuildEnv(env, values, { testEvent });
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).stdout.trim();
  const dirty =
    spawnSync('git', ['status', '--porcelain', '--', 'apps/mobile', 'packages'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).stdout.trim() !== '';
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
  writeFileSync(gradleFile, patchGradle(readFileSync(gradleFile, 'utf8')));
  step('./gradlew', ['assembleRelease', `-PreactNativeArchitectures=${abi}`], {
    cwd: join(MOBILE, 'android'),
    env: buildEnvironment,
  });
  mkdirSync(resolve(out), { recursive: true });
  const apk = join(resolve(out), `fitlog-staging-${abi}${testEvent ? '-test-event' : ''}.apk`);
  copyFileSync(join(MOBILE, 'android/app/build/outputs/apk/release/app-release.apk'), apk);
  const meta = {
    apk,
    bytes: statSync(apk).size,
    sha256: sha256(apk),
    commit,
    dirty,
    abi,
    applicationId: STAGING_APP_ID,
    variant: 'release',
    environment: 'staging',
    testEvent,
  };
  writeFileSync(`${apk}.json`, `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

const option = (argv, name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const out = option(argv, '--out');
  const file = option(argv, '--env-file');
  if (!out || !file) {
    process.stderr.write(
      'usage: node scripts/staging/build-apk.mjs --out <dir> --env-file <apps/mobile/.env.staging> [--test-event] [--abi <abi>]\n',
    );
    process.exitCode = 2;
  } else {
    try {
      const meta = build({
        out,
        values: readNamed(file, PUBLIC_NAMES),
        abi: option(argv, '--abi'),
        testEvent: argv.includes('--test-event'),
      });
      process.stdout.write(
        `built ${meta.apk} (${meta.bytes} bytes, ${meta.sha256}) from ${meta.commit}${meta.dirty ? ' (app files differ from it)' : ''}\n`,
      );
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
