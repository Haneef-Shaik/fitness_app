import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { invokedDirectly, REPO_ROOT } from '../backend/local-stack.mjs';
import { sha256 } from './apk-check.mjs';
import { PROTECTED_APP_ID } from './config.mjs';

// MB-1.google: builds the Android release APK that real Google sign-in needs on a phone. Google ties the Android OAuth
// client to the package name AND the SHA-1 of the signing key, so this build differs from the journey build
// (build-apk.mjs) in the opposite direction:
//   1. it keeps the real application id (com.fitlog.app), so Google recognises the app;
//   2. it is signed with the owner's dev keystore, never the generated debug key, from names in the git-ignored .env.ops;
//   3. it talks to hosted STAGING (public values from apps/mobile/.env.staging), with no fake-issuer flag and no
//      cleartext network config.
// It is for the owner's own reference phone: it installs over a real com.fitlog.app of another signature only after the
// owner has removed that one, and the journey suite still refuses it (it will not install com.fitlog.app).
//
// The keystore password is read from the environment or the ops file, handed to the Gradle child through ITS environment
// only (prebuild and apksigner get an environment without it), and never put in an argument list, a file or a message: errors name variables, not values.
//   node scripts/journeys/build-dev-apk.mjs --out <dir> [--app-env apps/mobile/.env.staging] [--ops-file .env.ops] [--abi arm64-v8a]

const MOBILE = join(REPO_ROOT, 'apps/mobile');
const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'];
export const DEV_KEYSTORE_NAMES = Object.freeze([
  'ANDROID_DEV_KEYSTORE_PATH',
  'ANDROID_DEV_KEY_ALIAS',
  'ANDROID_DEV_KEYSTORE_PASSWORD',
]);
const ALLOWED_PUBLIC = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
  'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
  'EXPO_PUBLIC_SENTRY_DSN',
  'EXPO_PUBLIC_EAS_PROJECT_ID',
];
const REQUIRED_PUBLIC = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
];

/** The NAME=value lines of a dotenv file as a Map. Comments, blank lines and anything not NAME=value are ignored. */
export function parseEnvFile(text) {
  const values = new Map();
  for (const line of text.split(/\r?\n/)) {
    const pair = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!pair) continue;
    const raw = pair[2].trim();
    values.set(pair[1], /^(["']).*\1$/.test(raw) ? raw.slice(1, -1) : raw);
  }
  return values;
}

/**
 * The dev keystore from the operator environment. Throws a message that names variables and never a value, so a log of
 * a failed run holds no password. `ANDROID_DEV_KEY_PASSWORD` is optional: a key password that differs from the store's.
 */
export function devSigning(env, { exists = existsSync, repoRoot = REPO_ROOT } = {}) {
  const missing = DEV_KEYSTORE_NAMES.filter((name) => !(env[name] ?? '').trim());
  if (missing.length)
    throw new Error(
      `The dev build needs ${missing.join(', ')} in .env.ops (or the environment); see .env.ops.example. It never falls back to the debug key`,
    );
  const path = env.ANDROID_DEV_KEYSTORE_PATH.trim();
  if (!isAbsolute(path)) throw new Error('ANDROID_DEV_KEYSTORE_PATH must be an absolute path');
  const inside = relative(repoRoot, path);
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside)))
    throw new Error('ANDROID_DEV_KEYSTORE_PATH must be outside the repository');
  if (!exists(path)) throw new Error('ANDROID_DEV_KEYSTORE_PATH does not name a file');
  const storePassword = env.ANDROID_DEV_KEYSTORE_PASSWORD;
  return {
    path,
    alias: env.ANDROID_DEV_KEY_ALIAS.trim(),
    storePassword,
    keyPassword: (env.ANDROID_DEV_KEY_PASSWORD ?? '').trim()
      ? env.ANDROID_DEV_KEY_PASSWORD
      : storePassword,
  };
}

const once = (text, needle, what) => {
  const count = text.split(needle).length - 1;
  if (count === 0) throw new Error(`The generated build.gradle has no ${what}; refusing to build`);
  if (count > 1) throw new Error(`The generated build.gradle must hold ${what} exactly once`);
};

const SIGNING_ANCHOR = 'signingConfigs {\n';
const RELEASE_LINE =
  '// see https://reactnative.dev/docs/signed-apk-android.\n            signingConfig signingConfigs.debug';
const FITLOG_DEV_BLOCK = `        fitlogDev {
            // MB-1.google dev build: the owner's dev keystore, read from the Gradle process environment.
            storeFile file(System.getenv('FITLOG_DEV_KEYSTORE_PATH'))
            storePassword System.getenv('FITLOG_DEV_KEYSTORE_PASSWORD')
            keyAlias System.getenv('FITLOG_DEV_KEY_ALIAS')
            keyPassword System.getenv('FITLOG_DEV_KEY_PASSWORD')
        }
`;

/** The generated app/build.gradle with a release signing config from the environment, instead of the generated debug key. */
export function patchSigning(text) {
  once(text, SIGNING_ANCHOR, 'signingConfigs block');
  once(text, RELEASE_LINE, 'release signingConfig line');
  return text
    .replace(SIGNING_ANCHOR, `${SIGNING_ANCHOR}${FITLOG_DEV_BLOCK}`)
    .replace(
      RELEASE_LINE,
      RELEASE_LINE.replace('signingConfigs.debug', 'signingConfigs.fitlogDev'),
    );
}

/** The public values the app is built with, checked: hosted staging over https, the publishable key, the web client id. */
function publicValues(app) {
  for (const name of REQUIRED_PUBLIC)
    if (!(app[name] ?? '').trim())
      throw new Error(`The dev build needs ${name} in the app env file`);
  if (!/^https:\/\//.test(app.EXPO_PUBLIC_SUPABASE_URL))
    throw new Error('EXPO_PUBLIC_SUPABASE_URL must be an https hosted project for the dev build');
  if (!/^sb_publishable_/.test(app.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY))
    throw new Error('The dev build takes a publishable key only');
  const publics = Object.entries(app).filter(([name]) => name.startsWith('EXPO_PUBLIC_'));
  // An allowlist: a test or probe flag (the fake issuer, the journey font scale, a benchmark, the kit gallery) must never
  // reach a build for a real account, whatever the env file holds.
  const unknown = publics.map(([name]) => name).filter((name) => !ALLOWED_PUBLIC.includes(name));
  if (unknown.length)
    throw new Error(
      `The dev build refuses EXPO_PUBLIC_ name(s) outside its allowlist: ${unknown.join(', ')}`,
    );
  return Object.fromEntries(publics);
}

/**
 * The build environment: the caller's, without any EXPO_PUBLIC_ value (so no fake-issuer flag survives), plus the staging
 * public values, and the keystore under FITLOG_DEV_* names for the Gradle child. The operator names are not passed on.
 */
export function devBuildEnv(base, app, signing) {
  const publics = publicValues(app);
  const kept = Object.entries(base).filter(
    ([name]) => !name.startsWith('EXPO_PUBLIC_') && !name.startsWith('ANDROID_DEV_'),
  );
  return {
    ...Object.fromEntries(kept),
    ...publics,
    NODE_ENV: 'production',
    // Expo would otherwise load apps/mobile/.env* files and bring other EXPO_PUBLIC_ values back into the bundle.
    EXPO_NO_DOTENV: '1',
    FITLOG_DEV_KEYSTORE_PATH: signing.path,
    FITLOG_DEV_KEY_ALIAS: signing.alias,
    FITLOG_DEV_KEYSTORE_PASSWORD: signing.storePassword,
    FITLOG_DEV_KEY_PASSWORD: signing.keyPassword,
  };
}

/** The environments of the build's steps. Only Gradle gets the keystore: prebuild runs package config plugins and apksigner needs none. */
export function buildEnvs(base, app, signing) {
  const gradle = devBuildEnv(base, app, signing);
  const prebuild = Object.fromEntries(
    Object.entries(gradle).filter(([name]) => !name.startsWith('FITLOG_DEV_')),
  );
  return { prebuild, gradle };
}

/** Problems in the built JS bundle: the local fake issuer must have been dropped by the bundler. */
export function bundleProblems(text) {
  const found = [];
  if (text.includes('EXPO_PUBLIC_AUTH_FAKE_OIDC_URL'))
    found.push('the bundle holds the fake issuer flag');
  if (text.includes('The fake issuer must be a local http'))
    found.push('the bundle holds the fake issuer source');
  return found;
}

/** Java and the Android SDK from the usual Homebrew places when the caller has not set them. */
export function withToolchain(env, exists = existsSync) {
  const out = { ...env };
  const jdk = '/opt/homebrew/opt/openjdk@17';
  if (!out.JAVA_HOME && exists(jdk)) out.JAVA_HOME = jdk;
  const sdk = '/opt/homebrew/share/android-commandlinetools';
  if (!out.ANDROID_HOME && !out.ANDROID_SDK_ROOT && exists(sdk)) out.ANDROID_HOME = sdk;
  if (out.JAVA_HOME) out.PATH = `${join(out.JAVA_HOME, 'bin')}:${out.PATH ?? ''}`;
  return out;
}

export function gradleArgs(abi) {
  if (!ABIS.includes(abi)) throw new Error(`Unknown ABI ${abi}; use one of ${ABIS.join(', ')}`);
  return ['assembleRelease', `-PreactNativeArchitectures=${abi}`];
}

function step(command, args, options) {
  const run = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (run.status !== 0)
    throw new Error(`${command} ${args[0]} failed (${run.error?.message ?? `exit ${run.status}`})`);
}

/** The signing certificate's SHA-1 of an APK, read with apksigner (no password needed). */
export function signerSha1(apk, env) {
  const sdk = env.ANDROID_HOME ?? env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Set ANDROID_HOME so apksigner can be found');
  const tools = join(sdk, 'build-tools');
  const newest = readdirSync(tools)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .at(-1);
  const run = spawnSync(join(tools, newest, 'apksigner'), ['verify', '--print-certs', apk], {
    encoding: 'utf8',
    env,
  });
  const found = /certificate SHA-1 digest: ([0-9a-f]{40})/i.exec(run.stdout ?? '');
  if (run.status !== 0 || !found) throw new Error('apksigner could not read the APK signature');
  return found[1].toLowerCase();
}

/** Builds the dev APK into `out`; returns its record. The record holds no secret. */
export function build({ out, appEnv, opsFile, abi = 'arm64-v8a', env = process.env }) {
  const operator = new Map(existsSync(opsFile) ? parseEnvFile(readFileSync(opsFile, 'utf8')) : []);
  const names = [...DEV_KEYSTORE_NAMES, 'ANDROID_DEV_KEY_PASSWORD'];
  const operatorEnv = Object.fromEntries(
    names.flatMap((name) => {
      const value = env[name] || operator.get(name);
      return value ? [[name, value]] : [];
    }),
  );
  const signing = devSigning(operatorEnv);
  gradleArgs(abi);
  const app = Object.fromEntries(parseEnvFile(readFileSync(appEnv, 'utf8')));
  const { prebuild, gradle } = buildEnvs(env, app, signing);
  const prebuildEnv = withToolchain(prebuild);
  const gradleEnv = withToolchain(gradle);

  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' });
  const dirty = spawnSync('git', ['status', '--porcelain', '--', 'apps/mobile', 'packages'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const packageJson = join(MOBILE, 'package.json');
  const original = readFileSync(packageJson);
  try {
    step('pnpm', ['exec', 'expo', 'prebuild', '--platform', 'android', '--no-install', '--clean'], {
      cwd: MOBILE,
      env: prebuildEnv,
    });
  } finally {
    writeFileSync(packageJson, original);
  }
  const gradleFile = join(MOBILE, 'android/app/build.gradle');
  writeFileSync(gradleFile, patchSigning(readFileSync(gradleFile, 'utf8')));
  step('./gradlew', gradleArgs(abi), { cwd: join(MOBILE, 'android'), env: gradleEnv });
  mkdirSync(resolve(out), { recursive: true });
  const apk = join(resolve(out), `fitlog-dev-${abi}.apk`);
  copyFileSync(join(MOBILE, 'android/app/build/outputs/apk/release/app-release.apk'), apk);
  const bundle = spawnSync('unzip', ['-p', apk, 'assets/index.android.bundle'], {
    maxBuffer: 256 * 1024 * 1024,
  });
  const problems = bundleProblems((bundle.stdout ?? Buffer.alloc(0)).toString('latin1'));
  if (bundle.status !== 0 || problems.length)
    throw new Error(
      `The built bundle failed its check: ${problems.join('; ') || 'could not read it'}`,
    );
  const meta = {
    apk,
    bytes: statSync(apk).size,
    sha256: sha256(apk),
    commit: commit.stdout.trim(),
    dirty: dirty.stdout.trim() !== '',
    abi,
    applicationId: PROTECTED_APP_ID,
    variant: 'release',
    signerSha1: signerSha1(apk, prebuildEnv),
    supabaseHost: new URL(app.EXPO_PUBLIC_SUPABASE_URL).host,
  };
  writeFileSync(`${apk}.json`, `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

function option(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

export function parseDevArgs(argv) {
  const appEnv = option(argv, '--app-env');
  const opsFile = option(argv, '--ops-file');
  return {
    out: option(argv, '--out'),
    abi: option(argv, '--abi') ?? 'arm64-v8a',
    ...(appEnv === undefined ? {} : { appEnv }),
    ...(opsFile === undefined ? {} : { opsFile }),
  };
}

if (invokedDirectly(import.meta.url)) {
  const args = parseDevArgs(process.argv.slice(2));
  if (!args.out) {
    process.stderr.write(
      'usage: node scripts/journeys/build-dev-apk.mjs --out <dir> [--app-env <file>] [--ops-file <file>] [--abi <abi>]\n',
    );
    process.exitCode = 2;
  } else {
    const meta = build({
      ...args,
      appEnv: args.appEnv ?? join(MOBILE, '.env.staging'),
      opsFile: args.opsFile ?? join(REPO_ROOT, '.env.ops'),
    });
    process.stdout.write(
      `built ${meta.apk} (${meta.bytes} bytes, sha256 ${meta.sha256}) signer SHA-1 ${meta.signerSha1}\n`,
    );
  }
}
