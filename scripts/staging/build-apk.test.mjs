import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAGING_APP_ID, patchGradle, stagingBuildEnv } from './build-apk.mjs';

// PL-2 box 2: the staging Android build. It has its own application id (never the real app's or the journeys'), takes only
// the three public values and the environment name, and refuses anything that points at a local or non-staging address.
const PUBLIC = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://stagingrefabcdefghij.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abcdefghij0123456789',
  EXPO_PUBLIC_SENTRY_DSN: 'https://publickey@o123.ingest.us.sentry.io/456',
};
const GRADLE = `android {\n    defaultConfig {\n        applicationId 'com.fitlog.app'\n        versionCode 1\n    }\n}\nreact {\n    // extraPackagerArgs = []\n}\n`;

test('the staging id is its own, under the app id, and neither protected id', () => {
  assert.equal(STAGING_APP_ID, 'com.fitlog.app.staging');
  assert.ok(
    !['com.fitlog.app', 'com.fitlog.app.bench', 'com.fitlog.app.journeys'].includes(STAGING_APP_ID),
  );
});

test('patchGradle sets the staging id and a cold Metro cache, once, and refuses a file it does not recognise', () => {
  const out = patchGradle(GRADLE);
  assert.match(out, /applicationId 'com\.fitlog\.app\.staging'/);
  assert.doesNotMatch(out, /applicationId 'com\.fitlog\.app'\n/);
  assert.match(out, /extraPackagerArgs = \["--reset-cache"\]/);
  assert.throws(() => patchGradle('nothing here'), /applicationId/);
  assert.throws(() => patchGradle(`${GRADLE}${GRADLE}`), /exactly once/);
});

test('stagingBuildEnv keeps no EXPO_PUBLIC value of the caller, adds the three public values and the environment name', () => {
  const env = stagingBuildEnv(
    {
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'x',
      EXPO_PUBLIC_GYM_PILOT: '1',
      PATH: '/bin',
      SUPABASE_ACCESS_TOKEN: 'sbp_secret_operator_token',
      SENTRY_AUTH_TOKEN: 'sntrys_operator',
      EXPO_TOKEN: 'expo_operator',
      AI_PROVIDER_API_KEY: 'ai_operator',
      SMTP_PASS: 'smtp_operator',
    },
    PUBLIC,
    {},
  );
  assert.equal(env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID, undefined);
  assert.equal(env.EXPO_PUBLIC_GYM_PILOT, undefined);
  assert.equal(env.EXPO_PUBLIC_APP_ENV, 'staging');
  assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, PUBLIC.EXPO_PUBLIC_SUPABASE_URL);
  assert.equal(env.EXPO_NO_DOTENV, '1');
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.SENTRY_DISABLE_AUTO_UPLOAD, 'true');
  assert.equal(
    env.SUPABASE_ACCESS_TOKEN,
    undefined,
    'no operator credential is in the build environment',
  );
  for (const name of ['SENTRY_AUTH_TOKEN', 'EXPO_TOKEN', 'AI_PROVIDER_API_KEY', 'SMTP_PASS']) {
    assert.equal(env[name], undefined, `${name} is not in the build environment`);
  }
  assert.equal(env.PATH, '/bin');
});

test('the test event flag is set only when asked', () => {
  assert.equal(stagingBuildEnv({}, PUBLIC, {}).EXPO_PUBLIC_SENTRY_TEST_EVENT, undefined);
  assert.equal(stagingBuildEnv({}, PUBLIC, { testEvent: true }).EXPO_PUBLIC_SENTRY_TEST_EVENT, '1');
});

test('GUARD: a local, plain-http, secret-key or malformed value is refused', () => {
  const bad = (change) => () => stagingBuildEnv({}, { ...PUBLIC, ...change }, {});
  assert.throws(bad({ EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55321' }), /https/);
  assert.throws(bad({ EXPO_PUBLIC_SUPABASE_URL: 'https://example.com' }), /supabase\.co/);
  assert.throws(
    bad({ EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abcdefghij0123456789' }),
    /publishable/,
  );
  assert.throws(
    bad({ EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'eyJhbGciOi.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig' }),
    /publishable/,
  );
  assert.throws(bad({ EXPO_PUBLIC_SENTRY_DSN: 'https://k@example.com/1' }), /Sentry/);
  assert.throws(bad({ EXPO_PUBLIC_SUPABASE_URL: undefined }), /EXPO_PUBLIC_SUPABASE_URL/);
});
