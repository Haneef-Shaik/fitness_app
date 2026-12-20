import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createTestUser, rotateTestPassword, rowCountsSql, testAccount } from './test-user.mjs';
import { writeFileSync } from 'node:fs';

// PL-2 box 2: a clearly named staging test account, confirmed through the auth admin API (so no email is sent), taken through
// onboarding by the member's own RPCs, with its password kept in a private file outside the repository. The keys are made up.
const STAGING = 'stagingrefabcdefghij';
const ENV = {
  SUPABASE_ACCESS_TOKEN: 'sbp_fake_access_token_value_123456',
  SUPABASE_STAGING_PROJECT_REF: STAGING,
  SUPABASE_STAGING_DB_PASSWORD: 'fake-db-password-value-123456',
};
const KEYS = [
  { name: 'service_role', type: 'legacy', api_key: 'legacy.service.token.value-0123456789' },
  { name: 'default', type: 'publishable', api_key: 'sb_publishable_abcdefghij0123456789' },
];

function harness({ failOnboarding = false, name = 'fitness_log_staging' } = {}) {
  const calls = [];
  const api = async (path) =>
    path.endsWith('reveal=true')
      ? { ok: true, status: 200, json: async () => KEYS }
      : { ok: true, status: 200, json: async () => ({ name }) };
  const send = async (url, init) => {
    calls.push({
      url,
      method: init.method,
      headers: init.headers,
      body: init.body ? JSON.parse(init.body) : null,
    });
    const path = new URL(url).pathname;
    if (path.endsWith('/admin/users'))
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'user-1' }) };
    if (path.endsWith('/token'))
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ access_token: 'user.access.token' }),
      };
    if (path.endsWith('complete_onboarding') && failOnboarding)
      return { ok: false, status: 400, text: async () => '{}' };
    if (path.endsWith('save_setup_step_v1'))
      return { ok: true, status: 200, text: async () => JSON.stringify({ setup_step: 'done' }) };
    return { ok: true, status: 200, text: async () => '{}' };
  };
  return { calls, api, send };
}

test('testAccount is clearly a test account on a reserved address, with a plain strong password', () => {
  const a = testAccount('abc');
  assert.match(a.email, /^pl2-staging-test-abc@fitlog-staging\.invalid$/);
  assert.match(a.password, /^[A-Za-z0-9]{28,}$/);
  assert.match(a.name, /STAGING TEST ACCOUNT/);
  assert.notEqual(testAccount('abc').password, a.password);
});

test('createTestUser confirms the account through the admin API, runs onboarding as the member, and keeps the password in a 0600 file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-tu-'));
  const credentialsFile = join(dir, 'staging-test-account.env');
  const h = harness();
  const out = [];
  try {
    const result = await createTestUser({
      env: ENV,
      api: h.api,
      send: h.send,
      credentialsFile,
      run: 'abc',
      write: (t) => out.push(t),
    });
    assert.equal(result.userId, 'user-1');
    const create = h.calls.find((c) => c.url.endsWith('/auth/v1/admin/users'));
    assert.equal(create.url.startsWith(`https://${STAGING}.supabase.co/`), true);
    assert.equal(create.body.email_confirm, true);
    assert.equal(create.body.user_metadata.test_account, true);
    assert.match(create.body.user_metadata.display_name, /STAGING TEST ACCOUNT/);
    const steps = h.calls.filter((c) => c.url.endsWith('/save_setup_step_v1'));
    assert.equal(steps.length, 5);
    for (const call of h.calls.filter((c) => c.url.includes('/rpc/')))
      assert.equal(call.headers.Authorization, 'Bearer user.access.token');
    assert.equal(statSync(credentialsFile).mode & 0o777, 0o600);
    const saved = readFileSync(credentialsFile, 'utf8');
    assert.match(saved, /^STAGING_TEST_EMAIL=pl2-staging-test-abc@fitlog-staging\.invalid$/m);
    assert.match(saved, /^STAGING_TEST_PASSWORD=[A-Za-z0-9]{28,}$/m);
    const text = out.join('') + JSON.stringify(result);
    assert.ok(!text.includes(create.body.password), 'the password is never printed or returned');
    assert.ok(!text.includes('legacy.service.token'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GUARD: nothing is sent to a project that is not the staging project', async () => {
  const h = harness({ name: 'fitness_log_production' });
  await assert.rejects(
    () =>
      createTestUser({
        env: ENV,
        api: h.api,
        send: h.send,
        credentialsFile: '/nonexistent/x',
        run: 'abc',
        write() {},
      }),
    /not named/,
  );
  assert.equal(h.calls.length, 0);
});

test('a failing onboarding step is named, without a response body or a key', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-tu-'));
  try {
    await assert.rejects(
      () =>
        createTestUser({
          env: ENV,
          api: harness({ failOnboarding: true }).api,
          send: harness({ failOnboarding: true }).send,
          credentialsFile: join(dir, 'c.env'),
          run: 'abc',
          write() {},
        }),
      (error) =>
        /complete_onboarding failed with 400/.test(error.message) &&
        !/legacy\.service/.test(error.message),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rowCountsSql counts only the one owner, by a validated uuid, and only reads', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const sql = rowCountsSql(id);
  assert.match(sql, /workout_sessions[\s\S]*owner_id = '123e4567/);
  assert.match(sql, /performed_sets/);
  assert.match(sql, /meal_items/);
  assert.doesNotMatch(sql, /\b(insert|update|delete|drop|alter|truncate)\b|;/i);
  assert.throws(() => rowCountsSql("x'; drop table profiles; --"), /uuid/);
});

test('rotateTestPassword sets a new password through the admin API, rewrites the 0600 file, and prints nothing secret', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-tu-'));
  const credentialsFile = join(dir, 'staging-test-account.env');
  const oldPassword = 'OldPasswordValue0123456789abcd1';
  writeFileSync(
    credentialsFile,
    `STAGING_TEST_EMAIL=pl2-staging-test-abc@fitlog-staging.invalid\nSTAGING_TEST_PASSWORD=${oldPassword}\nSTAGING_TEST_USER_ID=479c8167-d255-4888-8aed-2901112ea6bb\n`,
    { mode: 0o644 },
  );
  const h = harness();
  const out = [];
  try {
    const result = await rotateTestPassword({
      env: ENV,
      api: h.api,
      send: h.send,
      credentialsFile,
      write: (text) => out.push(text),
    });
    const put = h.calls.find((c) => c.url.includes('/auth/v1/admin/users/'));
    assert.equal(put.method, 'PUT');
    assert.equal(
      put.url,
      `https://${STAGING}.supabase.co/auth/v1/admin/users/479c8167-d255-4888-8aed-2901112ea6bb`,
    );
    assert.deepEqual(Object.keys(put.body), ['password']);
    assert.notEqual(put.body.password, oldPassword);
    assert.match(put.body.password, /^[A-Za-z0-9]{28,}$/);
    const saved = readFileSync(credentialsFile, 'utf8');
    assert.ok(saved.includes(`STAGING_TEST_PASSWORD=${put.body.password}\n`));
    assert.ok(!saved.includes(oldPassword));
    assert.match(saved, /^STAGING_TEST_EMAIL=pl2-staging-test-abc@fitlog-staging\.invalid$/m);
    assert.match(saved, /^STAGING_TEST_USER_ID=479c8167-d255-4888-8aed-2901112ea6bb$/m);
    assert.equal(statSync(credentialsFile).mode & 0o777, 0o600);
    const text = out.join('') + JSON.stringify(result);
    assert.ok(!text.includes(put.body.password) && !text.includes(oldPassword));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GUARD: nothing is rotated on a project that is not the staging project, and the file is kept if the call fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-tu-'));
  const credentialsFile = join(dir, 'staging-test-account.env');
  const original =
    'STAGING_TEST_EMAIL=a@fitlog-staging.invalid\nSTAGING_TEST_PASSWORD=keepme0123456789abcdefghijk1\nSTAGING_TEST_USER_ID=479c8167-d255-4888-8aed-2901112ea6bb\n';
  writeFileSync(credentialsFile, original);
  try {
    const wrong = harness({ name: 'fitness_log_production' });
    await assert.rejects(
      () =>
        rotateTestPassword({
          env: ENV,
          api: wrong.api,
          send: wrong.send,
          credentialsFile,
          write() {},
        }),
      /not named/,
    );
    assert.equal(wrong.calls.length, 0);
    const api = harness().api;
    let sentPassword = '';
    const send = async (_url, init) => {
      sentPassword = JSON.parse(init.body).password;
      return { ok: false, status: 500, text: async () => '{}' };
    };
    await assert.rejects(
      () => rotateTestPassword({ env: ENV, api, send, credentialsFile, write() {} }),
      (error) => {
        assert.match(error.message, /failed with 500/);
        assert.ok(sentPassword.length >= 28);
        assert.ok(
          !error.message.includes(sentPassword),
          'the error must not carry the new password',
        );
        return true;
      },
    );
    assert.equal(readFileSync(credentialsFile, 'utf8'), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
