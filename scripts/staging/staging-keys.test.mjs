import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { privilegedKeys, scanStagingBundle } from './scan-staging-bundle.mjs';

// PL-2 box 3: the scan also looks for the staging project's OWN privileged keys, by value, fetched into memory from the
// Management API and never printed. The keys here are made up.
const STAGING = 'stagingrefabcdefghij';
const ENV = {
  SUPABASE_ACCESS_TOKEN: 'sbp_fake_access_token_value_123456',
  SUPABASE_STAGING_PROJECT_REF: STAGING,
  SUPABASE_STAGING_DB_PASSWORD: 'fake-db-password-value-123456',
};
const SECRET = 'sb_secret_REALLOOKINGsecretvalue_0123456789';
const LEGACY = 'legacyservicetokenvalue-0123456789-abcdefghijklmnop';
const KEYS = [
  { name: 'anon', type: 'legacy', api_key: 'legacyanontokenvalue-0123456789' },
  { name: 'service_role', type: 'legacy', api_key: LEGACY },
  { name: 'default', type: 'publishable', api_key: 'sb_publishable_xyz0123456789' },
  { name: 'default', type: 'secret', api_key: SECRET },
];
function fakeApi({ name = 'fitness_log_staging', keys = KEYS } = {}) {
  const calls = [];
  return {
    calls,
    api: async (path) => {
      calls.push(path);
      if (path.endsWith('/api-keys?reveal=true'))
        return { ok: true, status: 200, json: async () => keys };
      return { ok: true, status: 200, json: async () => ({ name }) };
    },
  };
}
const bundle = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-stg-scan-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
};
const sink = () => {
  let text = '';
  return {
    write: (t) => (text += t),
    get text() {
      return text;
    },
  };
};

test('privilegedKeys returns the secret and service-role keys, never the publishable or anon ones', async () => {
  const f = fakeApi();
  assert.deepEqual(await privilegedKeys({ env: ENV, api: f.api }), [LEGACY, SECRET]);
  assert.ok(
    f.calls[0].endsWith(`/v1/projects/${STAGING}`),
    'the project is checked before any key is fetched',
  );
});

test('GUARD: keys are not fetched for a project that is not the staging project', async () => {
  const f = fakeApi({ name: 'fitness_log_production' });
  await assert.rejects(() => privilegedKeys({ env: ENV, api: f.api }), /not named/);
  assert.equal(f.calls.length, 1);
});

test('a project with no secret key at all is refused: the scan would not be looking for anything', async () => {
  await assert.rejects(
    () => privilegedKeys({ env: ENV, api: fakeApi({ keys: [KEYS[0], KEYS[2]] }).api }),
    /no privileged key/,
  );
});

test("positive control: a bundle holding the staging project's own secret key fails, naming the file and not the key", async () => {
  const dir = bundle({ 'bundles/index.android.bundle': `var k="${SECRET}"` });
  const out = sink();
  const err = sink();
  try {
    const code = await scanStagingBundle([dir], {
      env: ENV,
      api: fakeApi().api,
      stdout: out,
      stderr: err,
    });
    assert.equal(code, 1);
    assert.match(err.text, /index\.android\.bundle holds a secret key/);
    assert.doesNotMatch(err.text + out.text, /REALLOOKING/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('positive control: the legacy service-role key is caught by value even when it is not shaped like a token', async () => {
  const dir = bundle({ 'a.js': `var k="${LEGACY}"` });
  const err = sink();
  try {
    assert.equal(
      await scanStagingBundle([dir], { env: ENV, api: fakeApi().api, stdout: sink(), stderr: err }),
      1,
    );
    assert.match(err.text, /known operator secret/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a clean bundle passes, and the operator access token and database password are looked for too', async () => {
  const clean = bundle({ 'a.js': 'ok sb_publishable_xyz0123456789' });
  const leaky = bundle({ 'a.js': `x=${ENV.SUPABASE_STAGING_DB_PASSWORD}` });
  const out = sink();
  try {
    assert.equal(
      await scanStagingBundle([clean], {
        env: ENV,
        api: fakeApi().api,
        stdout: out,
        stderr: sink(),
      }),
      0,
    );
    assert.match(out.text, /4 named operator value\(s\)/);
    assert.equal(
      await scanStagingBundle([leaky], {
        env: ENV,
        api: fakeApi().api,
        stdout: sink(),
        stderr: sink(),
      }),
      1,
    );
  } finally {
    for (const dir of [clean, leaky]) rmSync(dir, { recursive: true, force: true });
  }
});
