import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_ID, PROTECTED_APP_ID } from './config.mjs';
import {
  DEV_KEYSTORE_NAMES,
  buildEnvs,
  devBuildEnv,
  devSigning,
  bundleProblems,
  gradleArgs,
  parseDevArgs,
  parseEnvFile,
  patchSigning,
} from './build-dev-apk.mjs';

const SECRET = 'sentinel-store-password-never-printed';
const ops = {
  ANDROID_DEV_KEYSTORE_PATH: '/Users/someone/.fitlog-keys/fitlog-dev.keystore',
  ANDROID_DEV_KEY_ALIAS: 'fitlogdev',
  ANDROID_DEV_KEYSTORE_PASSWORD: SECRET,
};
const exists = () => true;
const app = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://abcdefgh.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc',
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '123-web.apps.googleusercontent.com',
  EXPO_PUBLIC_SENTRY_DSN: 'https://k@o0.ingest.sentry.io/1',
};

const gradle = `android {
    defaultConfig {
        applicationId 'com.fitlog.app'
    }
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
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
            minifyEnabled true
        }
    }
}`;

test('parses a dotenv file: names and values, comments and blanks ignored, quotes stripped', () => {
  assert.deepEqual(
    [...parseEnvFile('# note\n\nA=1\nB="two words"\nC=\nlower=x\n D=ignored\n').entries()],
    [
      ['A', '1'],
      ['B', 'two words'],
      ['C', ''],
    ],
  );
});

test('signing comes from the three .env.ops names, and the password is carried but never in a message', () => {
  const signing = devSigning(ops, { exists });
  assert.equal(signing.path, ops.ANDROID_DEV_KEYSTORE_PATH);
  assert.equal(signing.alias, 'fitlogdev');
  assert.equal(signing.storePassword, SECRET);
  assert.equal(signing.keyPassword, SECRET);
  assert.equal(
    devSigning({ ...ops, ANDROID_DEV_KEY_PASSWORD: 'other' }, { exists }).keyPassword,
    'other',
  );
});

test('a missing name is refused by name, never by value, and no debug key is the fallback', () => {
  for (const name of DEV_KEYSTORE_NAMES) {
    const { [name]: _removed, ...rest } = ops;
    assert.throws(() => devSigning(rest, { exists }), new RegExp(name));
    assert.throws(() => devSigning({ ...ops, [name]: '  ' }, { exists }), new RegExp(name));
  }
  assert.throws(
    () => devSigning({ ...ops, ANDROID_DEV_KEY_ALIAS: '' }, { exists }),
    (error) => !String(error.message).includes(SECRET),
  );
});

test('a keystore that is not a file outside the repo is refused', () => {
  assert.throws(() => devSigning(ops, { exists: () => false }), /ANDROID_DEV_KEYSTORE_PATH/);
  assert.throws(
    () => devSigning({ ...ops, ANDROID_DEV_KEYSTORE_PATH: 'relative/dev.keystore' }, { exists }),
    /absolute/,
  );
  assert.throws(
    () =>
      devSigning(
        { ...ops, ANDROID_DEV_KEYSTORE_PATH: `${process.cwd()}/dev.keystore` },
        {
          exists,
          repoRoot: process.cwd(),
        },
      ),
    /outside the repository/,
  );
});

test('the signing block reads the keystore from the environment and replaces the debug key for release only', () => {
  const out = patchSigning(gradle);
  assert.match(out, /fitlogDev \{/);
  assert.match(out, /System\.getenv\('FITLOG_DEV_KEYSTORE_PATH'\)/);
  assert.match(out, /System\.getenv\('FITLOG_DEV_KEYSTORE_PASSWORD'\)/);
  assert.match(out, /release \{[\s\S]*signingConfig signingConfigs\.fitlogDev/);
  assert.match(out, /debug \{\n\s+signingConfig signingConfigs\.debug/);
  assert.match(out, new RegExp(`applicationId '${PROTECTED_APP_ID.replaceAll('.', '\\.')}'`));
  assert.ok(!out.includes(APP_ID));
  assert.ok(!out.includes(SECRET));
});

test('a generated gradle file that is not the expected shape is refused rather than signed with the debug key', () => {
  assert.throws(
    () => patchSigning(gradle.replace('signingConfigs {', 'signingConfigs2 {')),
    /signingConfigs/,
  );
  assert.throws(
    () =>
      patchSigning(
        gradle.replace(
          '// see https://reactnative.dev/docs/signed-apk-android.\n            signingConfig signingConfigs.debug',
          'x',
        ),
      ),
    /release/,
  );
  assert.throws(() => patchSigning(patchSigning(gradle)), /fitlogDev|signingConfigs|release/);
});

test('the build environment carries the staging public values and the keystore for the Gradle child only', () => {
  const env = devBuildEnv(
    {
      PATH: '/bin',
      EXPO_PUBLIC_AUTH_FAKE_OIDC_URL: 'http://127.0.0.1:1',
      EXPO_PUBLIC_X: 'stale',
      ANDROID_DEV_KEYSTORE_PASSWORD: SECRET,
    },
    app,
    devSigning(ops, { exists }),
  );
  assert.equal(env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID, app.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID);
  assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, app.EXPO_PUBLIC_SUPABASE_URL);
  assert.equal(env.EXPO_PUBLIC_AUTH_FAKE_OIDC_URL, undefined);
  assert.equal(env.EXPO_PUBLIC_X, undefined);
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.EXPO_NO_DOTENV, '1');
  assert.equal(env.FITLOG_DEV_KEYSTORE_PASSWORD, SECRET);
  assert.equal(env.FITLOG_DEV_KEY_ALIAS, 'fitlogdev');
  // The operator names are not passed on under their own names.
  assert.equal(env.ANDROID_DEV_KEYSTORE_PASSWORD, undefined);
});

test('a build that could not reach Google on hosted staging is refused before anything is generated', () => {
  const signing = devSigning(ops, { exists });
  for (const name of [
    'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
    'EXPO_PUBLIC_SUPABASE_URL',
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  ]) {
    assert.throws(() => devBuildEnv({}, { ...app, [name]: '' }, signing), new RegExp(name));
  }
  assert.throws(
    () => devBuildEnv({}, { ...app, EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55321' }, signing),
    /https/,
  );
  assert.throws(
    () =>
      devBuildEnv(
        {},
        { ...app, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'eyJ.service.role' },
        signing,
      ),
    /publishable/,
  );
});

test('a test-only flag in the app env file is refused, so the fake issuer can never ship in a real-account build', () => {
  const signing = devSigning(ops, { exists });
  assert.throws(
    () =>
      devBuildEnv(
        {},
        { ...app, EXPO_PUBLIC_AUTH_FAKE_OIDC_URL: 'http://127.0.0.1:56430' },
        signing,
      ),
    /EXPO_PUBLIC_AUTH_FAKE_OIDC_URL/,
  );
  assert.throws(
    () => devBuildEnv({}, { ...app, EXPO_PUBLIC_JOURNEY_FONT_SCALE: '2' }, signing),
    /JOURNEY/,
  );
});

test('the gradle command line never carries the password', () => {
  const args = gradleArgs('arm64-v8a');
  assert.deepEqual(args, ['assembleRelease', '-PreactNativeArchitectures=arm64-v8a']);
  assert.throws(() => gradleArgs('mips'), /ABI/);
});

test('the command line takes an output folder, the app env file and the ops file', () => {
  assert.deepEqual(parseDevArgs(['--out', 'o']), { out: 'o', abi: 'arm64-v8a' });
  assert.deepEqual(
    parseDevArgs(['--out', 'o', '--app-env', 'a', '--ops-file', 'b', '--abi', 'x86_64']),
    {
      out: 'o',
      appEnv: 'a',
      opsFile: 'b',
      abi: 'x86_64',
    },
  );
});

test('any EXPO_PUBLIC_ name outside the allowlist is refused, so a probe or gallery flag cannot ship in a real-account build', () => {
  const signing = devSigning(ops, { exists });
  for (const name of [
    'EXPO_PUBLIC_KIT_GALLERY',
    'EXPO_PUBLIC_TAP_PROBE',
    'EXPO_PUBLIC_COMMIT_BENCHMARK',
    'EXPO_PUBLIC_GYM_PILOT',
  ])
    assert.throws(() => devBuildEnv({}, { ...app, [name]: '1' }, signing), new RegExp(name));
  assert.doesNotThrow(() => devBuildEnv({}, app, signing));
});

test('the keystore reaches the Gradle child only: prebuild and apksigner get an environment without it', () => {
  const signing = devSigning(ops, { exists });
  const { prebuild, gradle } = buildEnvs({ PATH: '/bin' }, app, signing);
  assert.equal(gradle.FITLOG_DEV_KEYSTORE_PASSWORD, SECRET);
  assert.equal(gradle.FITLOG_DEV_KEY_ALIAS, 'fitlogdev');
  for (const name of Object.keys(prebuild)) assert.ok(!name.startsWith('FITLOG_DEV_'), name);
  assert.ok(!Object.values(prebuild).includes(SECRET));
  assert.equal(prebuild.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID, app.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID);
});

test('the built bundle is checked: the fake issuer source or its flag in the JS fails the build', () => {
  assert.deepEqual(bundleProblems('clean bundle text'), []);
  assert.match(bundleProblems('x EXPO_PUBLIC_AUTH_FAKE_OIDC_URL y')[0], /fake/i);
  assert.match(bundleProblems('The fake issuer must be a local http://host:port URL')[0], /fake/i);
});
