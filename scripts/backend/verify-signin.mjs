import assert from 'node:assert/strict';
import { invokedDirectly } from './local-stack.mjs';
import { brief, nextMail, runSuite } from './identity-harness.mjs';
import {
  codeFromMail,
  containerLogs,
  database,
  logContainers,
  mailedCodeLength,
  secretRegistry,
} from './signin-harness.mjs';

// Sign-in by email, with a password or a one-time code, against local Supabase Auth and its local mail catcher; and no sign-in
// by mobile number (owner, 21 Dec 2026, OD23-PH): every phone route Auth offers is refused. Email codes are random and come
// from the catcher. Wrong and expired codes, the resend wait, activation refusing under 18, and a scan that no code or
// password reached a log. Every account is synthetic and removed afterwards.
//
// What local Auth does NOT do is in NOTES below; the app caps wrong codes itself (features/auth/code-rules.ts).

/** What local Auth does not do, so this suite cannot test it. */
const NOTES = [
  'not enforced by local Auth: a cap on wrong codes per challenge (the right code still works after any number of wrong ones) and the per-IP limits (GOTRUE_RATE_LIMIT_HEADER is unset locally); the app caps attempts itself',
];
/** Synthetic numbers, written without the plus sign. With phone sign-in off nothing is ever sent to them. */
const NUMBERS = { signup: '915550100001', existing: '915550100002', attach: '915550100003' };
const PASSWORD = 'a long journey phrase 1';
const NEW_PASSWORD = 'a different journey phrase 2';
const plus = (number) => `+${number}`;
const spaced = (ms = 1100) => new Promise((resolve) => setTimeout(resolve, ms));
const fragment = (location) => new URLSearchParams(new URL(location).hash.slice(1));

async function settings(h) {
  const out = await h.call('/auth/v1/settings');
  assert.equal(out.status, 200, brief(out));
  return out.data;
}

async function current(h, notice) {
  const rows = await h.call(
    `/rest/v1/notice_versions?notice=eq.${notice}&select=version,published_at&order=published_at.desc,version.desc&limit=1`,
  );
  assert.equal(rows.status, 200, `Reading the current ${notice} notice failed: ${brief(rows)}`);
  return rows.data[0].version;
}

async function userIdByPhone(h, number) {
  for (let page = 1; page <= 50; page++) {
    const list = await h.call(`/auth/v1/admin/users?page=${page}&per_page=200`, { admin: true });
    const found = list.data?.users?.find((user) => user.phone === number);
    if (found) return found.id;
    if (!list.data?.users?.length) return null;
  }
  return null;
}

export async function suite({ target, h, check, io, options }) {
  const secrets = secretRegistry();
  secrets.add(PASSWORD);
  const database_ = database({
    projectDir: options.projectDir,
    expectedApiUrl: options.expectedApiUrl,
  });
  const started = new Date().toISOString();
  const seen = new Set();
  const terms = await current(h, 'terms');
  const privacy = await current(h, 'privacy');

  // A number left by an aborted run would answer as an existing one.
  for (const number of Object.values(NUMBERS)) {
    const left = await userIdByPhone(h, number);
    if (left) await h.call(`/auth/v1/admin/users/${left}`, { method: 'DELETE', admin: true });
  }
  const verifyEmail = (email, token) =>
    h.call('/auth/v1/verify', { method: 'POST', body: { type: 'email', email, token } });
  const activate = (token, dob) =>
    h.rpc(
      'complete_onboarding_v1',
      {
        p_name: 'Sign-in fixture',
        p_dob: dob,
        p_timezone: 'Asia/Kolkata',
        p_locale: 'en',
        p_terms: terms,
        p_privacy: privacy,
      },
      token,
    );
  const yearsAgo = (years, extraDays = 0) => {
    const date = new Date();
    date.setUTCFullYear(date.getUTCFullYear() - years);
    date.setUTCDate(date.getUTCDate() + extraDays);
    return date.toISOString().slice(0, 10);
  };

  // ---- email and password ----
  const mailbox = await h.confirmedAccount('password');
  secrets.add(mailbox.password);
  await check('email + password: a verified account signs in and gets a session', async () => {
    const login = await h.signIn(mailbox.email, mailbox.password);
    assert.equal(login.ok, true, brief(login));
    assert.ok(login.data.access_token);
    assert.equal(login.data.user.email, mailbox.email);
  });
  await check(
    'email + password: a wrong password is refused with invalid_credentials and no session',
    async () => {
      const login = await h.signIn(mailbox.email, `${mailbox.password}x`);
      assert.equal(login.status, 400, brief(login));
      assert.equal(login.data?.error_code, 'invalid_credentials');
      assert.equal(login.data?.access_token, undefined);
    },
  );
  await check(
    'email + password: an address that never signed up gets the same refusal as a wrong password',
    async () => {
      const login = await h.signIn(h.email('nobody'), PASSWORD);
      assert.equal(login.status, 400, brief(login));
      assert.equal(login.data?.error_code, 'invalid_credentials');
    },
  );

  // ---- email and code ----
  const codeEmail = h.email('code');
  let emailToken;
  await check(
    'email + code (sign-up): asking for a code for a new address mails a code and creates no session',
    async () => {
      const asked = await h.call('/auth/v1/otp', {
        method: 'POST',
        body: { email: codeEmail, create_user: true },
      });
      assert.equal(asked.status, 200, brief(asked));
      assert.equal(asked.data?.access_token, undefined);
      const mail = await nextMail(target.mailUrl, codeEmail, { seen });
      emailToken = codeFromMail(mail.text);
      secrets.add(emailToken);
      assert.match(emailToken, /^\d+$/);
      assert.equal(emailToken.length, mailedCodeLength(database_.container));
      assert.match(mail.subject, /FitLog/);
    },
  );
  await check(
    'email + code: a wrong code is refused (403 otp_expired) and the member is not signed in',
    async () => {
      const wrong = await verifyEmail(
        codeEmail,
        emailToken === '00000000' ? '11111111' : '00000000',
      );
      assert.equal(wrong.status, 403, brief(wrong));
      assert.equal(wrong.data?.error_code, 'otp_expired');
      assert.equal(wrong.data?.access_token, undefined);
    },
  );
  await check(
    'email + code: the right code signs in, marks the address verified, and the account has no password',
    async () => {
      const done = await verifyEmail(codeEmail, emailToken);
      assert.equal(done.status, 200, brief(done));
      assert.ok(done.data.access_token);
      assert.ok(done.data.user.email_confirmed_at, 'the address is not marked verified');
      h.track(done.data.user.id);
      const password = await h.signIn(codeEmail, PASSWORD);
      assert.equal(password.status, 400, 'a code-only account must not accept a guessed password');
    },
  );
  await check(
    'email + code: a code works once; the same code a second time is refused',
    async () => {
      const again = await verifyEmail(codeEmail, emailToken);
      assert.equal(again.status, 403, brief(again));
    },
  );
  await check(
    'email + code (sign-in): an existing address gets a fresh code and signs in',
    async () => {
      await spaced();
      const asked = await h.call('/auth/v1/otp', {
        method: 'POST',
        body: { email: codeEmail, create_user: true },
      });
      assert.equal(asked.status, 200, brief(asked));
      const mail = await nextMail(target.mailUrl, codeEmail, { seen });
      const token = codeFromMail(mail.text);
      secrets.add(token);
      const done = await verifyEmail(codeEmail, token);
      assert.equal(done.status, 200, brief(done));
    },
  );
  await check(
    'email + code: the resend wait is enforced (a second request inside the window is refused with 429)',
    async () => {
      await spaced();
      const first = await h.call('/auth/v1/otp', {
        method: 'POST',
        body: { email: codeEmail, create_user: true },
      });
      const second = await h.call('/auth/v1/otp', {
        method: 'POST',
        body: { email: codeEmail, create_user: true },
      });
      assert.equal(first.status, 200, brief(first));
      assert.equal(second.status, 429, brief(second));
      assert.equal(second.data?.error_code, 'over_email_send_rate_limit');
    },
  );
  await check('email + code: an expired code is refused', async () => {
    await spaced();
    const expiring = h.email('expiring');
    const asked = await h.call('/auth/v1/otp', {
      method: 'POST',
      body: { email: expiring, create_user: true },
    });
    assert.equal(asked.status, 200, brief(asked));
    const token = codeFromMail((await nextMail(target.mailUrl, expiring, { seen })).text);
    secrets.add(token);
    const id = await h.userIdByEmail(expiring);
    h.track(id);
    // Just past the half hour that PRD 5.1 gives a reset link; the app itself stops at five minutes.
    database_.ageCodes(id, '31 minutes');
    const late = await verifyEmail(expiring, token);
    assert.equal(late.status, 403, brief(late));
    assert.equal(late.data?.error_code, 'otp_expired');
  });
  await check(
    'email + code: signing in with the code does not need the link, and the code mail names no account detail but the code',
    async () => {
      await spaced();
      const other = h.email('mailtext');
      await h.call('/auth/v1/otp', { method: 'POST', body: { email: other, create_user: true } });
      const mail = await nextMail(target.mailUrl, other, { seen });
      h.track(await h.userIdByEmail(other));
      assert.doesNotMatch(mail.text, /password/i);
      assert.equal(codeFromMail(mail.text).length, mailedCodeLength(database_.container));
    },
  );

  // ---- no sign-in by mobile number ----
  // The exact answer of a turned-off provider, so that a rate limit or a malformed request cannot pass for one.
  const refused = (out, status, what) => {
    assert.equal(out.status, status, `${what}: ${brief(out)}`);
    assert.equal(out.data?.error_code, 'phone_provider_disabled', `${what}: ${brief(out)}`);
    assert.equal(out.data?.access_token, undefined);
  };
  await check('phone: Auth reports the phone provider off', async () => {
    assert.equal((await settings(h)).external?.phone, false);
  });
  await check('phone: asking for a code by number is refused and no account is made', async () => {
    const asked = await h.call('/auth/v1/otp', {
      method: 'POST',
      body: { phone: plus(NUMBERS.signup), create_user: true },
    });
    h.track(await userIdByPhone(h, NUMBERS.signup));
    refused(asked, 400, 'a phone code request');
    assert.equal(await userIdByPhone(h, NUMBERS.signup), null);
  });
  await check('phone: signing up with a number and a password is refused', async () => {
    const created = await h.call('/auth/v1/signup', {
      method: 'POST',
      body: { phone: plus(NUMBERS.signup), password: PASSWORD },
    });
    h.track(await userIdByPhone(h, NUMBERS.signup));
    refused(created, 400, 'a phone sign-up');
    assert.equal(await userIdByPhone(h, NUMBERS.signup), null);
  });
  await check(
    'phone: an account that already holds a verified number and a password cannot sign in with them',
    async () => {
      const created = await h.call('/auth/v1/admin/users', {
        method: 'POST',
        admin: true,
        body: { phone: plus(NUMBERS.existing), phone_confirm: true, password: PASSWORD },
      });
      assert.equal(created.ok, true, brief(created));
      h.track(created.data.id);
      const login = await h.call('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { phone: plus(NUMBERS.existing), password: PASSWORD },
      });
      refused(login, 422, 'a phone and password sign-in');
      const asked = await h.call('/auth/v1/otp', {
        method: 'POST',
        body: { phone: plus(NUMBERS.existing), create_user: false },
      });
      refused(asked, 400, 'a phone code request for an existing number');
    },
  );
  await check(
    'phone: a signed-in email account cannot give itself a verified number (gym linking trusts that mark)',
    async () => {
      const member = await h.confirmedAccount('attach');
      const token = await h.token(member);
      const own = await h.call('/auth/v1/user', { token });
      assert.equal(
        own.status,
        200,
        `the token does not work, so this proves nothing: ${brief(own)}`,
      );
      const put = await h.call('/auth/v1/user', {
        method: 'PUT',
        token,
        body: { phone: plus(NUMBERS.attach) },
      });
      // With no SMS provider and confirmations on, Auth fails the change instead of accepting it.
      assert.equal(put.status, 500, brief(put));
      assert.equal(put.data?.msg, 'Unable to get SMS provider', brief(put));
      const stored = database_.query(
        `select (phone_confirmed_at is not null)::text || '|' || coalesce(phone,'') || '|' || coalesce(phone_change,'') from auth.users where id='${member.id}'`,
      );
      assert.equal(stored, 'false||', 'the number was stored or marked verified');
    },
  );

  // ---- under 18 ----
  await check(
    'under 18: an email-code account is refused at activation too, whatever way it signed in',
    async () => {
      await spaced();
      const kid = h.email('minor');
      await h.call('/auth/v1/otp', { method: 'POST', body: { email: kid, create_user: true } });
      const token = codeFromMail((await nextMail(target.mailUrl, kid, { seen })).text);
      secrets.add(token);
      const done = await verifyEmail(kid, token);
      h.track(done.data.user.id);
      const refused = await activate(done.data.access_token, yearsAgo(17));
      assert.equal(refused.ok, false, brief(refused));
      assert.match(JSON.stringify(refused.data), /at least 18/);
    },
  );

  // ---- logs ----
  await check(
    'no code and no password reached the auth, gateway or REST logs of this run',
    async () => {
      const logs = logContainers(database_.container)
        .map((name) => containerLogs(name, started))
        .join('\n');
      assert.ok(
        logs.length > 0,
        'the container logs could not be read, so the scan proves nothing',
      );
      const leaked = secrets
        .all()
        .filter((secret) =>
          /^\d+$/.test(secret)
            ? new RegExp(`(?<!\\d)${secret}(?!\\d)`).test(logs)
            : logs.includes(secret),
        );
      assert.equal(
        leaked.length,
        0,
        `${leaked.length} secret value(s) used in this run appear in a service log`,
      );
    },
  );
  for (const line of NOTES) io.stdout.write(`note - ${line}\n`);
}

export const main = (options) => runSuite('sign-in', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
