import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applySettings,
  changedKeys,
  stagingAuthSettings,
  FORBIDDEN_KEY,
} from './auth-settings.mjs';
import { STAGING_NAME } from './deploy.mjs';

// PL-2 scope: staging auth settings (redirect URLs, password rule, email templates), applied by a PATCH to the Management API.
// What the tests hold: the body is exactly the reviewed keys, it can never carry a test number, a provider secret or an
// SMTP value (those belong to G13.test and OW-3.later), the password rule matches config.toml, the redirect list is the
// app's own scheme only (no localhost), and nothing is sent unless the target is the staging project.
const STAGING = 'stagingrefabcdefghij';
const ENV = {
  SUPABASE_ACCESS_TOKEN: 'sbp_fake_access_token_value_123456',
  SUPABASE_STAGING_PROJECT_REF: STAGING,
  SUPABASE_STAGING_DB_PASSWORD: 'fake-db-password-value-123456',
};
const TEMPLATES = {
  confirmation: '<p>{{ .Token }} confirm</p>',
  magic_link: '<p>{{ .Token }} link</p>',
};
const config = `[auth]\nminimum_password_length = 12\n[auth.email]\notp_length = 6\notp_expiry = 3600\n`;

test('the body holds the reviewed keys with the repo values, and no template unless asked (free plan, built-in sender)', () => {
  const plain = stagingAuthSettings({ templates: TEMPLATES, config });
  assert.ok(
    !Object.keys(plain).some(
      (key) => key.startsWith('mailer_templates_') || key.startsWith('mailer_subjects_'),
    ),
  );
  const body = stagingAuthSettings({ templates: TEMPLATES, config, withTemplates: true });
  assert.equal(body.password_min_length, 12);
  assert.equal(body.mailer_otp_length, 6);
  assert.equal(body.mailer_autoconfirm, false);
  assert.equal(body.site_url, 'fitlog://auth/callback');
  assert.equal(body.uri_allow_list, 'fitlog://auth/callback,fitlog:///auth/callback');
  assert.equal(body.mailer_templates_confirmation_content, TEMPLATES.confirmation);
  assert.equal(body.mailer_templates_magic_link_content, TEMPLATES.magic_link);
  assert.equal(body.external_anonymous_users_enabled, false);
});

test('the password rule follows config.toml, so the two cannot drift', () => {
  assert.equal(
    stagingAuthSettings({ templates: TEMPLATES, config: config.replace('12', '14') })
      .password_min_length,
    14,
  );
  assert.throws(
    () => stagingAuthSettings({ templates: TEMPLATES, config: '[auth]\n' }),
    /minimum_password_length/,
  );
});

test('a template without the code placeholder is refused: email must carry a code as well as a link', () => {
  assert.throws(
    () =>
      stagingAuthSettings({
        templates: { ...TEMPLATES, magic_link: '<p>no code</p>' },
        config,
        withTemplates: true,
      }),
    /magic_link/,
  );
});

test('the body never carries a test number, a provider secret or an SMTP value', () => {
  const body = stagingAuthSettings({ templates: TEMPLATES, config, withTemplates: true });
  for (const key of Object.keys(body)) assert.doesNotMatch(key, FORBIDDEN_KEY, key);
  assert.match('sms_test_otp', FORBIDDEN_KEY);
  assert.match('smtp_pass', FORBIDDEN_KEY);
  assert.match('external_google_secret', FORBIDDEN_KEY);
  assert.match('sms_twilio_auth_token', FORBIDDEN_KEY);
  assert.doesNotMatch(JSON.stringify(body), /localhost|127\.0\.0\.1|exp:\/\//);
});

test('changedKeys lists only keys whose value differs, and never prints a template body', () => {
  const body = stagingAuthSettings({ templates: TEMPLATES, config, withTemplates: true });
  const current = {
    ...body,
    password_min_length: 6,
    site_url: 'http://localhost:3000',
    mailer_templates_magic_link_content: 'old',
  };
  assert.deepEqual(changedKeys(current, body), [
    'mailer_templates_magic_link_content',
    'password_min_length',
    'site_url',
  ]);
  assert.deepEqual(changedKeys(body, body), []);
});

function fake({ name = STAGING_NAME, current = {}, patchStatus = 200 } = {}) {
  const calls = [];
  const api = async (path, init) => {
    calls.push({ path, method: init?.method ?? 'GET', body: init?.body });
    if (path === `/v1/projects/${STAGING}`)
      return { ok: true, status: 200, json: async () => ({ name }) };
    if (init?.method === 'PATCH')
      return { ok: patchStatus < 300, status: patchStatus, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => current };
  };
  return { calls, api };
}

test('apply sends one PATCH of the reviewed body to the staging project, after reading the current settings', async () => {
  const f = fake();
  const out = [];
  const body = stagingAuthSettings({ templates: TEMPLATES, config });
  const result = await applySettings({ env: ENV, body, api: f.api, write: (t) => out.push(t) });
  assert.deepEqual(
    f.calls.map((c) => c.method),
    ['GET', 'GET', 'PATCH'],
  );
  assert.equal(f.calls[2].path, `/v1/projects/${STAGING}/config/auth`);
  assert.deepEqual(JSON.parse(f.calls[2].body), body);
  assert.ok(result.changed.includes('password_min_length'));
  assert.ok(!out.join('').includes(TEMPLATES.confirmation));
});

test('dry run sends no PATCH', async () => {
  const f = fake();
  await applySettings({
    env: ENV,
    body: stagingAuthSettings({ templates: TEMPLATES, config }),
    api: f.api,
    write() {},
    dryRun: true,
  });
  assert.ok(!f.calls.some((c) => c.method === 'PATCH'));
});

test('GUARD: a project that is not the staging project gets no request but the name lookup', async () => {
  const f = fake({ name: 'fitness_log_production' });
  await assert.rejects(
    () =>
      applySettings({
        env: ENV,
        body: stagingAuthSettings({ templates: TEMPLATES, config }),
        api: f.api,
        write() {},
      }),
    /not named/,
  );
  assert.deepEqual(
    f.calls.map((c) => c.method),
    ['GET'],
  );
  const g = fake();
  await assert.rejects(
    () =>
      applySettings({
        env: { ...ENV, SUPABASE_PRODUCTION_PROJECT_REF: STAGING },
        body: {},
        api: g.api,
        write() {},
      }),
    /production/,
  );
  assert.equal(g.calls.length, 0);
});

test('GUARD: a body holding a forbidden key is refused before any request', async () => {
  const f = fake();
  await assert.rejects(
    () => applySettings({ env: ENV, body: { sms_test_otp: '1=2' }, api: f.api, write() {} }),
    /sms_test_otp/,
  );
  assert.equal(f.calls.length, 0);
});

test('GUARD: a staging project with mobile-number sign-in or SMS auto-confirm on fails the run, and nothing is patched', async () => {
  for (const current of [{ external_phone_enabled: true }, { sms_autoconfirm: true }]) {
    const f = fake({ current });
    await assert.rejects(
      () =>
        applySettings({
          env: ENV,
          body: stagingAuthSettings({ templates: TEMPLATES, config }),
          api: f.api,
          write() {},
        }),
      new RegExp(Object.keys(current)[0]),
    );
    assert.ok(!f.calls.some((c) => c.method === 'PATCH'));
  }
});

test('a refused PATCH is reported with its status and no body text', async () => {
  const f = fake({ patchStatus: 400 });
  await assert.rejects(
    () =>
      applySettings({
        env: ENV,
        body: stagingAuthSettings({ templates: TEMPLATES, config }),
        api: f.api,
        write() {},
      }),
    /status 400/,
  );
});
