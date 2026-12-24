import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { brief, nextMail, runSuite, verifyLink } from './identity-harness.mjs';
import { codeFromMail, database } from './signin-harness.mjs';

// QA-12: a password chosen before the address was confirmed is kept only when the confirmation comes from a message asked
// for soon after the account was made (20270113090000_qa12_unproven_password.sql). Rows are backdated instead of waiting.

// Local Auth sends at most one email per address per second (config max_frequency), so sends to one address are spaced.
const spaced = () => new Promise((resolve) => setTimeout(resolve, 1100));
const fragment = (location) => new URLSearchParams(new URL(location).hash.slice(1));

export async function suite({ target, h, check, options }) {
  const db = database(options);
  const seen = new Set();
  const post = (path, body, token) => h.call(`/auth/v1/${path}`, { method: 'POST', body, token });
  const mail = (address) => nextMail(target.mailUrl, address, { seen });

  async function signUp(label) {
    const account = { email: h.email(label), password: h.password() };
    const out = await post('signup', account);
    assert.equal(out.status, 200, `signup: ${brief(out)}`);
    h.track(out.data?.id ?? (await h.userIdByEmail(account.email)));
    return { ...account, first: await mail(account.email) };
  }
  /** An account made an hour ago and never confirmed. */
  async function unconfirmed(label) {
    const account = await signUp(label);
    const changed = db.query(
      `update auth.users set created_at = created_at - interval '1 hour', confirmation_sent_at = confirmation_sent_at - interval '1 hour'
        where email = '${account.email}' returning 1`,
    );
    assert.match(changed, /^1/, 'the account was not backdated');
    await spaced();
    return account;
  }
  const enterCode = async (address) => {
    const code = codeFromMail((await mail(address)).text);
    const out = await post('verify', { type: 'email', email: address, token: code });
    assert.equal(out.ok, true, `verify: ${brief(out)}`);
    return out.data.access_token;
  };
  const refused = async (address, password) => {
    const out = await h.signIn(address, password);
    assert.equal(out.status, 400, `the first password: ${brief(out)}`);
    assert.equal(out.data?.error_code, 'invalid_credentials', brief(out));
  };
  const accepted = async (address, password) => {
    const out = await h.signIn(address, password);
    assert.equal(out.ok, true, `sign-in: ${brief(out)}`);
  };

  await check('a late confirmation by code does not keep the first password', async () => {
    const account = await unconfirmed('by-code');
    assert.equal((await post('otp', { email: account.email, create_user: true })).status, 200);
    assert.ok(await enterCode(account.email), 'the confirmation gave no session');
    await refused(account.email, account.password);
  });

  await check(
    'a late confirmation through a second sign-up does not keep the first password',
    async () => {
      const account = await unconfirmed('by-signup');
      const own = h.password();
      assert.equal((await post('signup', { email: account.email, password: own })).status, 200);
      const token = await enterCode(account.email);
      await refused(account.email, account.password);
      // Auth stored no password from the second sign-up; it is set from the session, or by a reset.
      const set = await h.call('/auth/v1/user', { method: 'PUT', token, body: { password: own } });
      assert.equal(set.ok, true, brief(set));
      await accepted(account.email, own);
    },
  );

  await check(
    'a late confirmation through a password reset does not keep the first password',
    async () => {
      const account = await unconfirmed('by-reset');
      assert.equal((await post('recover', { email: account.email })).status, 200);
      const link = new URL(verifyLink((await mail(account.email)).text, 'recovery'));
      const used = await h.call(link.pathname + link.search);
      assert.ok(fragment(used.location).get('access_token'), 'the reset link gave no session');
      await refused(account.email, account.password);
    },
  );

  await check('a sign-up confirmed by its first message keeps its password', async () => {
    const account = await signUp('ordinary');
    const code = codeFromMail(account.first.text);
    const out = await post('verify', { type: 'email', email: account.email, token: code });
    assert.equal(out.ok, true, brief(out));
    await accepted(account.email, account.password);
  });

  await check('a second message asked for within ten minutes keeps the password', async () => {
    const account = await signUp('resend');
    await spaced();
    assert.equal((await post('resend', { email: account.email, type: 'signup' })).status, 200);
    await enterCode(account.email);
    await accepted(account.email, account.password);
  });

  await check('the window holds on both sides of its boundary', async () => {
    for (const [minutes, then] of [
      [9, accepted],
      [11, refused],
    ]) {
      const account = await signUp(`window-${minutes}`);
      // Only the account is aged: its one message was then asked for `minutes` after it was made.
      db.query(
        `update auth.users set created_at = created_at - interval '${minutes} minutes' where email = '${account.email}'`,
      );
      const code = codeFromMail(account.first.text);
      const out = await post('verify', { type: 'email', email: account.email, token: code });
      assert.equal(out.ok, true, brief(out));
      await then(account.email, account.password);
    }
  });

  const passwordSet = async (token) => {
    const out = await h.rpc('account_password_set_v1', {}, token);
    assert.equal(out.ok, true, `account_password_set_v1: ${brief(out)}`);
    return out.data;
  };
  /** A member who confirms late, by a code asked for after the window. Returns their session token. */
  async function lateMember(label) {
    const account = await unconfirmed(label);
    assert.equal((await post('otp', { email: account.email, create_user: false })).status, 200);
    return { ...account, token: await enterCode(account.email) };
  }

  await check(
    'the app can ask whether the caller has a stored password, and only the caller',
    async () => {
      const late = await lateMember('asks');
      assert.equal(await passwordSet(late.token), false);
      const usual = await signUp('asks-usual');
      const first = await post('verify', {
        type: 'email',
        email: usual.email,
        token: codeFromMail(usual.first.text),
      });
      assert.equal(first.ok, true, brief(first));
      assert.equal(await passwordSet(first.data.access_token), true);
      // Auth gives a sign-up by code alone a random password, so such an account is not told that one was lost.
      const codeOnly = h.email('asks-code-only');
      assert.equal((await post('otp', { email: codeOnly, create_user: true })).status, 200);
      const byCode = await enterCode(codeOnly);
      h.track(await h.userIdByEmail(codeOnly));
      assert.equal(await passwordSet(byCode), true);
      const anonymous = await h.rpc('account_password_set_v1', {});
      assert.equal(anonymous.data?.code, '42501', brief(anonymous));
    },
  );

  await check(
    'a member who confirms late sets a password from that session and signs in with it',
    async () => {
      const late = await lateMember('sets');
      const password = h.password();
      const set = await h.call('/auth/v1/user', {
        method: 'PUT',
        token: late.token,
        body: { password },
      });
      assert.equal(set.ok, true, brief(set));
      await accepted(late.email, password);
      assert.equal(await passwordSet(late.token), true);
    },
  );

  await check(
    'a member who confirms late deletes their account after confirming with a new code',
    async () => {
      const late = await lateMember('deletes');
      const notices = await h.call(
        '/rest/v1/notice_versions?select=notice,version&order=published_at.desc,version.desc',
      );
      const of = (notice) => notices.data.find((row) => row.notice === notice).version;
      const activated = await h.rpc(
        'complete_onboarding_v1',
        {
          p_name: 'QA-12 late member',
          p_dob: '1990-05-01',
          p_timezone: 'Asia/Kolkata',
          p_locale: 'en',
          p_terms: of('terms'),
          p_privacy: of('privacy'),
        },
        late.token,
      );
      assert.equal(activated.ok, true, brief(activated));
      const remove = (token) =>
        h.rpc(
          'account_deletion_request_v1',
          { p_operation_id: randomUUID(), p_confirmed: true },
          token,
        );
      db.query(
        `update auth.sessions set created_at = now() - interval '11 minutes' where user_id in (select id from auth.users where email = '${late.email}')`,
      );
      const stale = await remove(late.token);
      assert.equal(stale.data?.code, '42501', `an old session: ${brief(stale)}`);
      await spaced();
      assert.equal((await post('otp', { email: late.email, create_user: false })).status, 200);
      const done = await remove(await enterCode(late.email));
      assert.equal(done.ok, true, `after a new code: ${brief(done)}`);
    },
  );

  await check('a confirmed account keeps its password through a later code and reset', async () => {
    const account = await signUp('confirmed');
    const code = codeFromMail(account.first.text);
    const first = await post('verify', { type: 'email', email: account.email, token: code });
    assert.equal(first.ok, true, brief(first));
    db.query(
      `update auth.users set created_at = created_at - interval '1 hour' where email = '${account.email}'`,
    );
    await spaced();
    assert.equal((await post('otp', { email: account.email })).status, 200);
    await enterCode(account.email);
    await accepted(account.email, account.password);
    await spaced();
    assert.equal((await post('recover', { email: account.email })).status, 200);
    const link = new URL(verifyLink((await mail(account.email)).text, 'recovery'));
    const used = await h.call(link.pathname + link.search);
    assert.ok(fragment(used.location).get('access_token'), 'the reset link gave no session');
    await accepted(account.email, account.password);
  });
}

export const main = (options) => runSuite('unproven password', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
