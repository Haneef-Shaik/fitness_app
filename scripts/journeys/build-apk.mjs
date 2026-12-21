import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { invokedDirectly, REPO_ROOT } from '../backend/local-stack.mjs';
import { sha256 } from './apk-check.mjs';
import { APP_API_URL, APP_ID, PROTECTED_APP_ID } from './config.mjs';

// Builds the Android release APK the journeys run on: `expo prebuild`, then `gradlew assembleRelease`, from the
// current checkout. Three things differ from a store build, all in the generated (gitignored) android/ folder:
//   1. its own application id (APP_ID), so it never replaces the real app or its unsynced work on a shared phone;
//   2. a network security config that allows plain http to 127.0.0.1 only: the app talks to the fault proxy through
//      `adb reverse`, and the local stack has no TLS;
//   3. Metro starts cold (--reset-cache): its cache key does not include the EXPO_PUBLIC_ values (MS-2 finding).
// The bundle gets the proxy URL and the replay's publishable key. prebuild rewrites apps/mobile/package.json; the
// original bytes are put back afterwards.
//   node scripts/journeys/build-apk.mjs --out <dir> --key <publishable key> [--abi arm64-v8a|x86_64]

const MOBILE = join(REPO_ROOT, 'apps/mobile');
const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'];
const PROTECTED_ID_LINE = `applicationId '${PROTECTED_APP_ID}'`;
const PACKAGER_LINE = '// extraPackagerArgs = []';

export const NETWORK_SECURITY_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- QA-11 journey build only: plain http to the loopback fault proxy, nothing else. -->
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`;

const once = (text, needle, what) => {
  const count = text.split(needle).length - 1;
  if (count === 0) throw new Error(`The generated build.gradle has no ${what}; refusing to build`);
  if (count > 1) throw new Error(`The generated build.gradle must hold ${what} exactly once`);
};

/** The generated app/build.gradle with the journey application id and a cold Metro cache. */
export function patchGradle(text) {
  once(text, PROTECTED_ID_LINE, `applicationId '${PROTECTED_APP_ID}'`);
  once(text, PACKAGER_LINE, 'extraPackagerArgs line');
  return text
    .replace(PROTECTED_ID_LINE, `applicationId '${APP_ID}'`)
    .replace(PACKAGER_LINE, 'extraPackagerArgs = ["--reset-cache"]');
}

/** The generated AndroidManifest.xml pointing at the loopback-only network security config. */
export function patchManifest(text) {
  if (text.includes('networkSecurityConfig'))
    throw new Error('The manifest already has a network security config');
  if (!text.includes('<application '))
    throw new Error('The generated manifest has no <application element');
  return text.replace(
    '<application ',
    '<application android:networkSecurityConfig="@xml/journey_network_security" ',
  );
}

/**
 * The build environment: the caller's, without any EXPO_PUBLIC_ flag, plus the proxy URL and the replay key. `fontScale`
 * (QA-3) bakes a fixed text size into this journey build only, for the 200% text check on a phone whose setting cannot be
 * changed; a build without it follows the phone's text size.
 */
export function buildEnv(
  base,
  publishableKey,
  fontScale,
  startupTrace = false,
  gymPilot = false,
  checkinProbe = false,
) {
  if (fontScale !== undefined && !(Number(fontScale) >= 1 && Number(fontScale) <= 3))
    throw new Error('The journey font scale must be from 1 to 3');
  if (!/^sb_publishable_/.test(publishableKey ?? ''))
    throw new Error('The journey build takes a publishable key only');
  // No Sentry token reaches a journey build: it points at the local replay and uploads nothing anywhere (the source-map upload step of the
  // generated android project would otherwise stop the build asking for a token).
  const env = Object.fromEntries(
    Object.entries(base).filter(
      ([name]) => !name.startsWith('EXPO_PUBLIC_') && !name.startsWith('SENTRY_AUTH'),
    ),
  );
  return {
    ...env,
    EXPO_PUBLIC_SUPABASE_URL: APP_API_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
    ...(fontScale === undefined ? {} : { EXPO_PUBLIC_JOURNEY_FONT_SCALE: String(fontScale) }),
    // QA-3.cold: a build that writes its start-up stages to the log (`lib/startup-trace.ts`); only when asked.
    ...(startupTrace ? { EXPO_PUBLIC_STARTUP_TRACE: '1' } : {}),
    // G18.app: a build with the gym pilot on (the join flow and the gym card are pilot screens); only when asked.
    ...(gymPilot ? { EXPO_PUBLIC_GYM_PILOT: '1' } : {}),
    // G19.app: the check-in measurement seam (AC08, NF-03): stage log lines and a poster-text field on the scan screen. Journey builds only.
    ...(checkinProbe ? { EXPO_PUBLIC_G19_PROBE: '1' } : {}),
    SENTRY_DISABLE_AUTO_UPLOAD: 'true',
    NODE_ENV: 'production',
    // Expo would otherwise load apps/mobile/.env* files and bring EXPO_PUBLIC_ flags back into the bundle.
    EXPO_NO_DOTENV: '1',
  };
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

/** Builds the release APK into `out` and returns its path, size, hash and the commit it was built from. */
export function build({
  out,
  publishableKey,
  abi = 'arm64-v8a',
  env = process.env,
  fontScale,
  startupTrace = false,
  gymPilot = false,
  checkinProbe = false,
}) {
  const buildEnvironment = buildEnv(
    env,
    publishableKey,
    fontScale,
    startupTrace,
    gymPilot,
    checkinProbe,
  );
  // The commit and whether app files differ from it, read before anything is generated or compiled.
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' });
  // Any change under the app or the shared packages, untracked files included, marks the build as not of `commit`.
  const dirty = spawnSync('git', ['status', '--porcelain', '--', 'apps/mobile', 'packages'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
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
  const manifest = join(MOBILE, 'android/app/src/main/AndroidManifest.xml');
  writeFileSync(manifest, patchManifest(readFileSync(manifest, 'utf8')));
  const xmlDir = join(MOBILE, 'android/app/src/main/res/xml');
  mkdirSync(xmlDir, { recursive: true });
  writeFileSync(join(xmlDir, 'journey_network_security.xml'), NETWORK_SECURITY_XML);
  step('./gradlew', gradleArgs(abi), { cwd: join(MOBILE, 'android'), env: buildEnvironment });
  mkdirSync(resolve(out), { recursive: true });
  const apk = join(
    resolve(out),
    `fitlog-journeys-${abi}${fontScale ? `-text${fontScale}` : ''}${startupTrace ? '-trace' : ''}${gymPilot ? '-gympilot' : ''}${checkinProbe ? '-probe' : ''}.apk`,
  );
  copyFileSync(join(MOBILE, 'android/app/build/outputs/apk/release/app-release.apk'), apk);
  const meta = {
    apk,
    bytes: statSync(apk).size,
    sha256: sha256(apk),
    commit: commit.stdout.trim(),
    dirty: dirty.stdout.trim() !== '',
    abi,
    applicationId: APP_ID,
    variant: 'release',
    apiUrl: APP_API_URL,
    fontScale: fontScale ?? null,
    startupTrace,
    gymPilot,
    checkinProbe,
  };
  writeFileSync(`${apk}.json`, `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

function option(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

/** The command line as build() takes it; `--font-scale` (1 to 3) is the QA-3 large-text build. */
export function parseBuildArgs(argv) {
  const fontScale = option(argv, '--font-scale');
  return {
    out: option(argv, '--out'),
    publishableKey: option(argv, '--key'),
    abi: option(argv, '--abi') ?? 'arm64-v8a',
    ...(fontScale === undefined ? {} : { fontScale }),
    ...(argv.includes('--startup-trace') ? { startupTrace: true } : {}),
    ...(argv.includes('--gym-pilot') ? { gymPilot: true } : {}),
    ...(argv.includes('--checkin-probe') ? { checkinProbe: true } : {}),
  };
}

if (invokedDirectly(import.meta.url)) {
  const args = parseBuildArgs(process.argv.slice(2));
  if (!args.out || !args.publishableKey) {
    process.stderr.write(
      'usage: node scripts/journeys/build-apk.mjs --out <dir> --key <publishable key> [--abi <abi>] [--font-scale 1..3] [--startup-trace] [--gym-pilot] [--checkin-probe]\n',
    );
    process.exitCode = 2;
  } else {
    const meta = build(args);
    process.stdout.write(
      `built ${meta.apk} (${meta.bytes} bytes, ${meta.sha256}) from ${meta.commit}\n`,
    );
  }
}
