import assert from 'node:assert/strict';
import { invokedDirectly } from './local-stack.mjs';
import { brief, nextMail, runSuite, verifyLink } from './identity-harness.mjs';

// MB-1 box 1, email part (PRD 5.1): signup, verification and reset against local Supabase Auth and its local mailbox. An
// unverified address cannot sign in or write cloud data; a reset link works once; reset and signup answer the same whether
// or not the address has an account; passwords need 12 characters. Every address is synthetic and removed afterwards.

const fragment = (location) => new URLSearchParams(new URL(location).hash.slice(1));
const query = (location) => new URL(location).searchParams;
// Local Auth sends at most one email per address per second (config max_frequency), so sends to one address are spaced.
const spaced = () => new Promise((resolve) => setTimeout(resolve, 1100));

async function current(h, notice) {
  const rows = await h.call(
    `/rest/v1/notice_versions?notice=eq.${notice}&select=version,published_at&order=published_at.desc,version.desc&limit=1`,
  );
  assert.equal(rows.status, 200, `Reading the current ${notice} notice failed: ${brief(rows)}`);
  return rows.data[0].version;
}

export async function suite({ target, h, check }) {
  const seen = new Set();
  const address = h.email('signup');
  const secret = h.password();
  const terms = await current(h, 'terms');
  const privacy = await current(h, 'privacy');

  await check('a password shorter than 12 characters is refused at signup', async () => {
    const weak = await h.call('/auth/v1/signup', {
      method: 'POST',
      body: { email: h.email('weak'), password: 'aA1!short' },
    });
    assert.equal(weak.status, 422, brief(weak));
    assert.equal(weak.data?.error_code ?? weak.data?.code, 'weak_password', brief(weak));
  });
  const signup = await h.call('/auth/v1/signup', {
    method: 'POST',
    body: { email: address, password: secret },
  });
  assert.equal(signup.status, 200, `Signup failed: ${brief(signup)}`);
  h.track(signup.data?.id ?? (await h.userIdByEmail(address)));

  await check('signup returns no session before the address is verified', async () => {
    assert.equal(signup.data?.access_token, undefined);
    assert.equal(signup.data?.email_confirmed_at ?? null, null);
  });
  await check('an unverified address cannot sign in', async () => {
    const login = await h.signIn(address, secret);
    assert.equal(login.status, 400, brief(login));
    assert.equal(login.data?.error_code, 'email_not_confirmed', brief(login));
  });
  await check(
    'signup for an address that already has an account answers like a new signup',
    async () => {
      await spaced();
      const again = await h.call('/auth/v1/signup', {
        method: 'POST',
        body: { email: address, password: h.password() },
      });
      assert.equal(again.status, signup.status, brief(again));
      assert.equal(again.data?.access_token, undefined);
      assert.deepEqual(Object.keys(again.data ?? {}).sort(), Object.keys(signup.data ?? {}).sort());
    },
  );

  const confirmation = await nextMail(target.mailUrl, address, { seen });
  await check(
    'the verification link signs the member in once and marks the address verified',
    async () => {
      const verified = await h.call(
        new URL(verifyLink(confirmation.text, 'signup')).pathname +
          new URL(verifyLink(confirmation.text, 'signup')).search,
      );
      assert.equal(verified.status, 303, brief(verified));
      assert.ok(fragment(verified.location).get('access_token'), 'the redirect carries no session');
      const login = await h.signIn(address, secret);
      assert.equal(login.ok, true, brief(login));
      assert.ok(login.data.user.email_confirmed_at, 'the address is not marked verified');
    },
  );
  await check('a verified member can activate with the current notices', async () => {
    const token = (await h.signIn(address, secret)).data.access_token;
    const done = await h.rpc(
      'complete_onboarding_v1',
      {
        p_name: 'Email fixture',
        p_dob: '1990-05-01',
        p_timezone: 'Asia/Kolkata',
        p_locale: 'en',
        p_terms: terms,
        p_privacy: privacy,
      },
      token,
    );
    assert.equal(done.ok, true, brief(done));
  });

  // Reset (PRD 5.1: single-use links, generic responses).
  await spaced();
  const unknown = h.email('nobody');
  const known = await h.call('/auth/v1/recover', { method: 'POST', body: { email: address } });
  const missing = await h.call('/auth/v1/recover', { method: 'POST', body: { email: unknown } });
  await check('reset answers the same for an address with and without an account', async () => {
    assert.equal(known.status, 200, brief(known));
    assert.equal(missing.status, known.status, brief(missing));
    assert.deepEqual(missing.data, known.data);
  });
  const recovery = await nextMail(target.mailUrl, address, { seen });
  const link = new URL(verifyLink(recovery.text, 'recovery'));
  let resetToken;
  await check('the reset link signs the member in and lets them set a new password', async () => {
    const used = await h.call(link.pathname + link.search);
    assert.equal(used.status, 303, brief(used));
    resetToken = fragment(used.location).get('access_token');
    assert.ok(resetToken, 'the redirect carries no session');
    const changed = await h.call('/auth/v1/user', {
      method: 'PUT',
      token: resetToken,
      body: { password: `${secret}-new` },
    });
    assert.equal(changed.ok, true, brief(changed));
    assert.equal(
      (await h.signIn(address, `${secret}-new`)).ok,
      true,
      'the new password does not sign in',
    );
    assert.equal((await h.signIn(address, secret)).status, 400, 'the old password still signs in');
  });
  await check('a reset link that was already used is refused', async () => {
    const reused = await h.call(link.pathname + link.search);
    assert.equal(reused.status, 303, brief(reused));
    const answer = new URL(reused.location).hash
      ? fragment(reused.location)
      : query(reused.location);
    assert.equal(answer.get('access_token'), null, 'a reused link issued a session');
    assert.equal(
      answer.get('error_code'),
      'otp_expired',
      `unexpected redirect ${answer.get('error_code')}`,
    );
  });
  await check('a reset token cannot be replayed through the verify API either', async () => {
    const replay = await h.call('/auth/v1/verify', {
      method: 'POST',
      body: { type: 'recovery', token_hash: link.searchParams.get('token') },
    });
    assert.ok(replay.status === 403 || replay.status === 400, brief(replay));
    assert.equal(replay.data?.access_token, undefined);
  });
}

export const main = (options) => runSuite('auth email', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
