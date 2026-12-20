import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseToml } from './auth-config.mjs';
import { harness, resolveTarget, verifyLink } from './identity-harness.mjs';
import { LOCAL_API_URL, projectId, REPO_ROOT } from './local-stack.mjs';
import { REPLAY_PROJECT_ID, REPLAY_SUITES, replayConfig, verify } from './replay-project.mjs';
import { dayAfter, yearsBefore } from './verify-onboarding.mjs';

// Pure checks of MB-1's suite plumbing. Nothing here reaches Docker, Supabase or the network.
const status = (body) => async () => ({ status: 0, stdout: JSON.stringify(body), stderr: '' });
const keys = { PUBLISHABLE_KEY: 'sb_publishable_x', SECRET_KEY: 'sb_secret_never_print' };

test('the replay config gets its own project id and 564xx ports, and no shared-stack port survives', () => {
  const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
  const replay = replayConfig(shared);
  assert.equal(projectId(replay), REPLAY_PROJECT_ID);
  assert.notEqual(projectId(shared), REPLAY_PROJECT_ID);
  for (const port of ['55320', '55321', '55322', '55323', '55324', '55327', '55329'])
    assert.doesNotMatch(replay, new RegExp(`=\\s*${port}\\b`));
  assert.match(replay, /^port = 56421$/m);
  assert.match(replay, /^enable_manual_linking = true$/m);
  assert.match(
    replay,
    /\[auth\.external\.keycloak\]\nenabled = true\nclient_id = "fitlog-local-test"/,
  );
  assert.match(replay, /skip_nonce_check = false\n\n\[auth\.web3\.solana\]/);
  assert.throws(
    () => replayConfig(shared.replace(/^\[auth\.web3\.solana\]$/m, '')),
    /auth config was not applied/,
  );
});

test('a 553xx port the replay does not map is refused rather than shared', () => {
  const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
  assert.throws(() => replayConfig(`${shared}\n[future]\nport = 55399\n`), /shared-stack port/);
  assert.throws(
    () => replayConfig(`${shared}\n[future]\nsmtp_port = 55325\n`),
    /shared-stack port/,
  );
});

test('the auth settings the email suite relies on are pinned in the shared config', () => {
  const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
  const email = shared.slice(shared.indexOf('[auth.email]'), shared.indexOf('[auth.sms]'));
  assert.match(
    email,
    /^enable_confirmations = true$/m,
    'email signup must need verification (box 1: unverified email)',
  );
  assert.ok(
    Number(/^minimum_password_length = (\d+)$/m.exec(shared)?.[1]) >= 12,
    'the weak-password check expects at least 12 characters',
  );
});

test('the replay run starts a fresh replay, runs every suite bound to it, and always stops it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-mb1-replay-test-'));
  const crashed = mkdtempSync(join(tmpdir(), 'fitlog-mb1-replay-test-'));
  try {
    const calls = [];
    const ran = [];
    const run = (command, args) => {
      calls.push(args.slice(2, 3)[0]);
      assert.ok(args.includes(join(dir, '')) || args.includes(dir));
      return { status: 0 };
    };
    const failed = verify(dir, {
      run,
      suite: (script, args) => {
        ran.push([script, ...args]);
        return script.endsWith('verify-ac16.mjs') ? 1 : 0;
      },
    });
    assert.deepEqual(calls, ['start', 'stop']);
    assert.deepEqual(failed, ['scripts/backend/verify-ac16.mjs']);
    assert.equal(ran.length, REPLAY_SUITES.length);
    for (const [, target, apiUrl] of ran) {
      assert.equal(target, dir);
      assert.ok(apiUrl === undefined || apiUrl === 'http://127.0.0.1:56421');
    }
    assert.equal(
      projectId(readFileSync(join(dir, 'supabase/config.toml'), 'utf8')),
      REPLAY_PROJECT_ID,
    );
    const stopped = [];
    assert.throws(
      () =>
        verify(crashed, {
          run: (c, args) => {
            stopped.push(args[2]);
            return { status: 0 };
          },
          suite: () => {
            throw new Error('suite crashed');
          },
        }),
      /suite crashed/,
    );
    assert.deepEqual(stopped, ['start', 'stop'], 'a crashed suite still stops the replay');
  } finally {
    for (const path of [dir, crashed]) rmSync(path, { recursive: true, force: true });
  }
});

test('the suites refuse a non-loopback or mismatched target without printing its keys', async () => {
  await assert.rejects(
    resolveTarget({ expectedApiUrl: 'https://example.supabase.co', run: status({}) }),
    /not a loopback/,
  );
  await assert.rejects(
    resolveTarget({
      run: status({
        API_URL: 'http://127.0.0.1:56421',
        MAILPIT_URL: 'http://127.0.0.1:56424',
        ...keys,
      }),
    }),
    (error) => {
      assert.match(error.message, /expected http:\/\/127\.0\.0\.1:55321/);
      assert.doesNotMatch(error.message, /sb_secret/);
      return true;
    },
  );
  await assert.rejects(
    resolveTarget({
      run: status({ API_URL: LOCAL_API_URL, MAILPIT_URL: 'http://mail.example.com', ...keys }),
    }),
    /loopback local mailbox/,
  );
  await assert.rejects(
    resolveTarget({ run: async () => ({ status: 1, stdout: JSON.stringify(keys), stderr: '' }) }),
    (error) => !error.message.includes('sb_secret'),
  );
  const target = await resolveTarget({
    run: status({ API_URL: LOCAL_API_URL, MAILPIT_URL: 'http://127.0.0.1:55324', ...keys }),
  });
  assert.deepEqual(target, {
    apiUrl: LOCAL_API_URL,
    mailUrl: 'http://127.0.0.1:55324',
    publishableKey: keys.PUBLISHABLE_KEY,
    secretKey: keys.SECRET_KEY,
  });
});

test('verify links are found by type, with HTML entities decoded', () => {
  const html =
    '<a href="http://127.0.0.1:55321/auth/v1/verify?token=abc&amp;type=recovery&amp;redirect_to=http://127.0.0.1:8081">Reset</a>';
  assert.equal(
    verifyLink(html, 'recovery'),
    'http://127.0.0.1:55321/auth/v1/verify?token=abc&type=recovery&redirect_to=http://127.0.0.1:8081',
  );
  assert.throws(() => verifyLink(html, 'signup'), /No signup link/);
});

test('fixture addresses are synthetic and unique, and cleanup deletes only tracked accounts', async () => {
  const calls = [];
  const send = async (url, init) => {
    calls.push({ url, method: init.method });
    return new Response(null, { status: 204 });
  };
  const h = harness(
    { apiUrl: LOCAL_API_URL, publishableKey: 'p', secretKey: 's' },
    { fetch: send, runId: 'run' },
  );
  assert.equal(h.email('a'), 'fitlog-mb1-a-run-1@example.invalid');
  assert.equal(h.email('a'), 'fitlog-mb1-a-run-2@example.invalid');
  assert.deepEqual(await h.cleanup(), []);
  assert.equal(calls.length, 0);
  h.track('00000000-0000-4000-8000-000000000001');
  assert.deepEqual(await h.cleanup(), []);
  assert.ok(calls.every((call) => call.method === 'DELETE'));
  assert.ok(calls.at(-1).url.endsWith('/auth/v1/admin/users/00000000-0000-4000-8000-000000000001'));
  assert.ok(
    !calls.some((call) => call.url.includes('consent_events')),
    'consent events leave only with their account',
  );
});

test('adult-age dates follow Postgres for 29 February', () => {
  assert.equal(yearsBefore('2026-12-03', 18), '2008-12-03');
  assert.equal(yearsBefore('2044-02-29', 18), '2026-02-28');
  assert.equal(dayAfter('2008-12-31'), '2009-01-01');
});

test('config.toml carries the Google provider section: id and secret from the environment, nonce always checked', () => {
  const shared = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
  const google = parseToml(shared)['auth.external.google'];
  assert.ok(google, 'the [auth.external.google] section is missing');
  assert.equal(google.client_id, 'env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)');
  assert.equal(google.secret, 'env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)');
  assert.equal(google.skip_nonce_check, 'false');
  // Off until a value is supplied, so a stack without the secret still starts; never a literal id or secret.
  assert.equal(google.enabled, 'false');
  assert.doesNotMatch(google.client_id, /apps\.googleusercontent\.com/);
  // The replay still gets its own fake-issuer slot beside it.
  const replay = replayConfig(shared);
  assert.match(replay, /\[auth\.external\.google\]/);
  assert.match(replay, /\[auth\.external\.keycloak\]\nenabled = true/);
});
