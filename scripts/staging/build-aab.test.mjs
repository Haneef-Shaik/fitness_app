import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bundleBuildEnv,
  patchBundleGradle,
  pushFile,
  pushLine,
  reportLine,
  signArgs,
} from './build-aab.mjs';

// The Play testing bundle: its own Play package name (permanent once uploaded), pointed at staging, never debug-signed.
const GRADLE = `def enableMinifyInReleaseBuilds = (findProperty('android.enableMinifyInReleaseBuilds') ?: false).toBoolean()
android {
    defaultConfig {
        applicationId 'com.fitlog.app'
        versionCode 1
    }
    signingConfigs {
        debug {
            keyAlias 'androiddebugkey'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}
react {
    // extraPackagerArgs = []
}
`;

test('takes the Play package name, sets the version code and leaves the release unsigned', () => {
  const out = patchBundleGradle(GRADLE, 7);
  assert.match(out, /applicationId 'com\.haneefshaik\.fitlog'\n/);
  assert.doesNotMatch(out, /'com\.fitlog\.app'/);
  assert.match(out, /versionCode 7\n/);
  assert.match(out, /extraPackagerArgs = \["--reset-cache"\]/);
  // The debug build type keeps its key; the release build type loses it.
  assert.equal(out.split('signingConfig signingConfigs.debug').length - 1, 1);
  assert.doesNotMatch(out.slice(out.indexOf('release {')), /signingConfig /);
});

test('refuses a project generated for another application id', () => {
  const journeys = GRADLE.replace("'com.fitlog.app'", "'com.fitlog.app.journeys'");
  assert.throws(() => patchBundleGradle(journeys, 1), /applicationId 'com\.fitlog\.app'/);
});

test('refuses a version code Play would reject', () => {
  for (const bad of [0, -1, 1.5, Number.NaN, 2100000001])
    assert.throws(() => patchBundleGradle(GRADLE, bad), /version code/);
});

test('refuses when the release signing line is not where expected', () => {
  const moved = GRADLE.replace(
    '            signingConfig signingConfigs.debug\n            minifyEnabled',
    '            minifyEnabled',
  );
  assert.throws(() => patchBundleGradle(moved, 1), /release signing/);
});

test('refuses a project whose release build would no longer be shrunk', () => {
  const renamed = GRADLE.replace('android.enableMinifyInReleaseBuilds', 'android.somethingElse');
  assert.throws(() => patchBundleGradle(renamed, 1), /R8/);
  const fixed = GRADLE.replace('minifyEnabled enableMinifyInReleaseBuilds', 'minifyEnabled false');
  assert.throws(() => patchBundleGradle(fixed, 1), /R8/);
});

test('signing keeps the password off the command line and needs all three values', () => {
  const values = {
    ANDROID_UPLOAD_KEYSTORE_PATH: '/tmp/k.jks',
    ANDROID_UPLOAD_KEY_ALIAS: 'fitlog-upload',
    ANDROID_UPLOAD_KEYSTORE_PASSWORD: 'not-a-real-password',
  };
  const args = signArgs(values, 'in.aab', 'out.aab');
  assert.ok(!args.join(' ').includes(values.ANDROID_UPLOAD_KEYSTORE_PASSWORD));
  assert.ok(args.includes('-storepass:env'));
  assert.deepEqual(args.slice(-2), ['in.aab', 'fitlog-upload']);
  assert.throws(
    () => signArgs({ ...values, ANDROID_UPLOAD_KEY_ALIAS: '' }, 'in.aab', 'out.aab'),
    /ANDROID_UPLOAD_KEY_ALIAS/,
  );
});

const VALUES = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://stagingrefabcdefghij.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abcdefghij0123456789',
  EXPO_PUBLIC_SENTRY_DSN: 'https://publickey@o123.ingest.us.sentry.io/456',
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '123-abc.apps.googleusercontent.com',
};

test('the tester build offers Google sign-in and carries no QA or pilot switch', () => {
  const env = bundleBuildEnv(
    { PATH: '/bin', EXPO_PUBLIC_GYM_PILOT: '1', SUPABASE_ACCESS_TOKEN: 'x' },
    VALUES,
  );
  assert.equal(env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID, VALUES.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID);
  assert.equal(env.EXPO_PUBLIC_APP_ENV, 'staging');
  assert.equal(env.EXPO_PUBLIC_GYM_PILOT, undefined);
  assert.equal(env.SUPABASE_ACCESS_TOKEN, undefined);
  assert.throws(
    () => bundleBuildEnv({}, { ...VALUES, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '' }),
    /EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID/,
  );
});

test('the report button is built in only with an Apps Script address, and the build says which it is', () => {
  const url = 'https://script.google.com/macros/s/AKfy-test_1/exec';
  const env = bundleBuildEnv({}, { ...VALUES, EXPO_PUBLIC_REPORT_URL: url }, '301-e79987f5');
  assert.equal(env.EXPO_PUBLIC_REPORT_URL, url);
  assert.equal(env.EXPO_PUBLIC_BUILD_ID, '301-e79987f5');
  assert.equal(bundleBuildEnv({}, VALUES).EXPO_PUBLIC_REPORT_URL, undefined);
  for (const bad of ['http://127.0.0.1:1', 'https://evil.test/macros/s/x/exec', `${url}?x=1`])
    assert.throws(
      () => bundleBuildEnv({}, { ...VALUES, EXPO_PUBLIC_REPORT_URL: bad }),
      /EXPO_PUBLIC_REPORT_URL/,
    );
});

test('the build says out loud whether it has the report button', () => {
  assert.match(reportLine({ EXPO_PUBLIC_REPORT_URL: 'https://x' }), /^report button: ON/);
  assert.match(reportLine({}), /^report button: OFF.*EXPO_PUBLIC_REPORT_URL.*BUG-LOOP\.md/);
});

const services = (...names) =>
  JSON.stringify({
    client: names.map((package_name) => ({
      client_info: { android_client_info: { package_name } },
    })),
  });

test('push is built in only with a Firebase file for the Play app, and the build says which it is', () => {
  const at = '/repo/google-services.json';
  const read = (text) => () => {
    if (text === null) throw Object.assign(new Error('no such file'), { code: 'ENOENT' });
    return text;
  };
  assert.equal(pushFile(at, read(services('com.other', 'com.haneefshaik.fitlog'))), at);
  assert.equal(pushFile(at, read(null)), null);
  assert.throws(() => pushFile(at, read(services('com.fitlog.app'))), /com\.haneefshaik\.fitlog/);
  assert.throws(() => pushFile(at, read('{"type":"service_account"}')), /com\.haneefshaik\.fitlog/);
  assert.throws(() => pushFile(at, read('not json')), /google-services\.json/);

  const on = bundleBuildEnv({}, VALUES, '', at);
  assert.deepEqual([on.EXPO_PUBLIC_PUSH_ENABLED, on.GOOGLE_SERVICES_FILE], ['1', at]);
  const off = bundleBuildEnv(
    { EXPO_PUBLIC_PUSH_ENABLED: '1', GOOGLE_SERVICES_FILE: '/elsewhere.json' },
    VALUES,
  );
  assert.deepEqual(
    [off.EXPO_PUBLIC_PUSH_ENABLED, off.GOOGLE_SERVICES_FILE],
    [undefined, undefined],
  );
  assert.match(pushLine(at), /^push messages: ON/);
  assert.match(pushLine(null), /^push messages: OFF.*google-services\.json.*PUSH-MESSAGES\.md/);
});
