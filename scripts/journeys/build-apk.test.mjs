import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_API_URL, APP_ID } from './config.mjs';
import {
  NETWORK_SECURITY_XML,
  buildEnv,
  gradleArgs,
  parseBuildArgs,
  patchGradle,
  patchManifest,
} from './build-apk.mjs';

const gradle = `android {
    // extraPackagerArgs = []
    namespace 'com.fitlog.app'
    defaultConfig {
        applicationId 'com.fitlog.app'
    }
}`;
const manifest = `<manifest>
  <application android:name=".MainApplication" android:allowBackup="true">
  </application>
</manifest>`;

test('the journey build gets its own application id and a cold Metro cache, and keeps the namespace', () => {
  const out = patchGradle(gradle);
  assert.match(out, new RegExp(`applicationId '${APP_ID.replaceAll('.', '\\.')}'`));
  assert.doesNotMatch(out, /applicationId 'com\.fitlog\.app'/);
  assert.match(out, /namespace 'com\.fitlog\.app'/);
  assert.match(out, /extraPackagerArgs = \["--reset-cache"\]/);
});

test('a generated gradle file without the expected lines is refused, not silently built as the real app', () => {
  assert.throws(
    () => patchGradle(gradle.replace("applicationId 'com.fitlog.app'", '')),
    /applicationId/,
  );
  assert.throws(
    () => patchGradle(gradle.replace('// extraPackagerArgs = []', '')),
    /extraPackagerArgs/,
  );
  assert.throws(() => patchGradle(`${gradle}\napplicationId 'com.fitlog.app'`), /exactly once/);
});

test('cleartext is allowed for the loopback proxy only, through a network security config', () => {
  const out = patchManifest(manifest);
  assert.match(out, /<application android:networkSecurityConfig="@xml\/journey_network_security" /);
  assert.doesNotMatch(out, /usesCleartextTraffic/);
  assert.match(NETWORK_SECURITY_XML, /<base-config cleartextTrafficPermitted="false"/);
  assert.match(NETWORK_SECURITY_XML, /<domain includeSubdomains="false">127\.0\.0\.1<\/domain>/);
  assert.doesNotMatch(NETWORK_SECURITY_XML, /10\.0\.2\.2|localhost/);
  assert.throws(() => patchManifest('<manifest></manifest>'), /<application/);
  assert.throws(() => patchManifest(out), /already/);
});

test('the bundle points at the proxy with the replay key, and no gallery, specimen or benchmark flag leaks in', () => {
  const env = buildEnv(
    {
      PATH: '/bin',
      EXPO_PUBLIC_KIT_GALLERY: '1',
      EXPO_PUBLIC_TYPE_SPECIMEN: '1',
      EXPO_PUBLIC_COMMIT_BENCHMARK: '1',
      EXPO_PUBLIC_GYM_PILOT: '1',
      EXPO_PUBLIC_SUPABASE_URL: 'https://example.invalid',
    },
    'sb_publishable_test',
  );
  assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, APP_API_URL);
  assert.equal(env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, 'sb_publishable_test');
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.EXPO_NO_DOTENV, '1', 'no .env file can bring a flag back');
  assert.equal(env.PATH, '/bin');
  for (const name of Object.keys(env).filter((k) => k.startsWith('EXPO_PUBLIC_')))
    assert.ok(
      ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'].includes(name),
      `${name} leaked into the build`,
    );
  assert.throws(() => buildEnv({}, 'sb_secret_x'), /publishable/);
});

test('the gradle task is the release variant for one named ABI', () => {
  assert.deepEqual(gradleArgs('arm64-v8a'), [
    'assembleRelease',
    '-PreactNativeArchitectures=arm64-v8a',
  ]);
  assert.deepEqual(gradleArgs('x86_64'), ['assembleRelease', '-PreactNativeArchitectures=x86_64']);
  assert.throws(() => gradleArgs('mips'), /ABI/);
});

test('a journey build takes a text size only when asked, and only from 100% to 300% (QA-3)', () => {
  const key = 'sb_publishable_x';
  assert.equal(buildEnv({}, key).EXPO_PUBLIC_JOURNEY_FONT_SCALE, undefined);
  assert.equal(buildEnv({}, key, 2).EXPO_PUBLIC_JOURNEY_FONT_SCALE, '2');
  // A text size from the caller's own environment never gets into the build.
  assert.equal(
    buildEnv({ EXPO_PUBLIC_JOURNEY_FONT_SCALE: '2' }, key).EXPO_PUBLIC_JOURNEY_FONT_SCALE,
    undefined,
  );
  for (const bad of [0, 0.5, 4, 'abc']) assert.throws(() => buildEnv({}, key, bad), /font scale/);
});

test('the command line carries the font scale to the build, and a build without it follows the phone', () => {
  assert.deepEqual(
    parseBuildArgs([
      '--out',
      '/o',
      '--key',
      'sb_publishable_x',
      '--abi',
      'arm64-v8a',
      '--font-scale',
      '2',
    ]),
    { out: '/o', publishableKey: 'sb_publishable_x', abi: 'arm64-v8a', fontScale: '2' },
  );
  const plain = parseBuildArgs(['--out', '/o', '--key', 'sb_publishable_x']);
  assert.equal(plain.abi, 'arm64-v8a');
  assert.equal('fontScale' in plain, false);
});

test('a start-up trace build is made only when asked, and the flag never comes from the caller environment (QA-3.cold)', () => {
  const key = 'sb_publishable_x';
  assert.equal(buildEnv({}, key).EXPO_PUBLIC_STARTUP_TRACE, undefined);
  assert.equal(buildEnv({}, key, undefined, true).EXPO_PUBLIC_STARTUP_TRACE, '1');
  assert.equal(
    buildEnv({ EXPO_PUBLIC_STARTUP_TRACE: '1' }, key).EXPO_PUBLIC_STARTUP_TRACE,
    undefined,
  );
  const plain = parseBuildArgs(['--out', '/o', '--key', key]);
  assert.equal('startupTrace' in plain, false);
  assert.equal(parseBuildArgs(['--out', '/o', '--key', key, '--startup-trace']).startupTrace, true);
});

test('a gym pilot build (G18.app) is made only when asked, and the flag never comes from the caller environment', () => {
  const key = 'sb_publishable_x';
  assert.equal(buildEnv({}, key).EXPO_PUBLIC_GYM_PILOT, undefined);
  assert.equal(buildEnv({}, key, undefined, false, true).EXPO_PUBLIC_GYM_PILOT, '1');
  assert.equal(buildEnv({ EXPO_PUBLIC_GYM_PILOT: '1' }, key).EXPO_PUBLIC_GYM_PILOT, undefined);
  const plain = parseBuildArgs(['--out', '/o', '--key', key]);
  assert.equal('gymPilot' in plain, false);
  assert.equal(parseBuildArgs(['--out', '/o', '--key', key, '--gym-pilot']).gymPilot, true);
});

test('the journey build never uploads source maps: no Sentry token gets in and the upload step is switched off (G18.app)', () => {
  const env = buildEnv(
    { SENTRY_AUTH_TOKEN: 'sntrys_x', SENTRY_ORG: 'o', PATH: '/bin' },
    'sb_publishable_x',
  );
  assert.equal(env.SENTRY_DISABLE_AUTO_UPLOAD, 'true');
  assert.equal(env.SENTRY_AUTH_TOKEN, undefined);
  assert.equal(env.PATH, '/bin');
});

test('the check-in probe (G19.app) is in a build only when asked, never from the caller environment, and is recorded by the build command line', () => {
  const key = 'sb_publishable_x';
  assert.equal(buildEnv({}, key).EXPO_PUBLIC_G19_PROBE, undefined);
  assert.equal(buildEnv({}, key, undefined, false, false, true).EXPO_PUBLIC_G19_PROBE, '1');
  assert.equal(buildEnv({ EXPO_PUBLIC_G19_PROBE: '1' }, key).EXPO_PUBLIC_G19_PROBE, undefined);
  const plain = parseBuildArgs(['--out', '/o', '--key', key]);
  assert.equal('checkinProbe' in plain, false);
  assert.equal(parseBuildArgs(['--out', '/o', '--key', key, '--checkin-probe']).checkinProbe, true);
});
