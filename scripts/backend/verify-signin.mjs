import assert from 'node:assert/strict';
import { invokedDirectly } from './local-stack.mjs';
import { brief, nextMail, runSuite } from './identity-harness.mjs';
import {
  codeFromMail,
  containerLogs,
  database,
  logContainers,
  numberPool,
  plus,
  secretRegistry,
  testNumbers,
} from './signin-harness.mjs';

// G13.test box 2 (D24, PRD 5.1): sign-in by email or phone, each by password or by a one-time code, against local Supabase Auth
// and its local mail catcher. Phone codes are the FIXED codes of the test numbers in config.toml (read from the project's own
// copy); email codes are random and come from the catcher. Wrong and expired codes, the resend wait, activation refusing under
// 18, and a scan that no code or password reached a log. Every account is synthetic and removed afterwards. Nothing is sent to
// a real number or address, and a number that is not a test number is never used (it would reach the placeholder provider).
//
// What local Auth does NOT do is in NOTES below and in the handoff; the app caps wrong codes itself (features/auth/code-rules.ts)
// and the provider must cap them for real SMS (G13).

/** What local Auth does not do, so this suite cannot test it. Each is in the handoff with its consequence. */
const NOTES = [
  'not enforced by local Auth: a cap on wrong codes per challenge (the right code still works after any number of wrong ones) and the per-IP limits (GOTRUE_RATE_LIMIT_HEADER is unset locally); the app caps attempts itself',
  "a test number's fixed code never expires in Auth (only the hosted expiry date ends it), so an expired phone code is shown for email here; the app enforces the five-minute life itself",
  'Auth answers a code request for an existing number with a message_id and a new number with none: an account-existence signal in the body that the app never shows',
];
const PASSWORD = 'a long journey phrase 1';
const NEW_PASSWORD = 'a different journey phrase 2';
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
  const { numbers, code } = testNumbers(options.projectDir);
  const nextNumber = numberPool(numbers);
  const secrets = secretRegistry();
  secrets.add(code);
  secrets.add(PASSWORD);
  secrets.add(NEW_PASSWORD);
  const database_ = database({
    projectDir: options.projectDir,
    expectedApiUrl: options.expectedApiUrl,
  });
  const started = new Date().toISOString();
  const seen = new Set();
  const terms = await current(h, 'terms');
  const privacy = await current(h, 'privacy');

  const phoneOn = (await settings(h)).external?.phone === true;
  assert.ok(
    phoneOn,
    "phone sign-in is OFF on this stack: it was started before G13.test's supabase/config.toml. The owner must restart it (`pnpm exec supabase stop` then `start`), never this suite. Run the suite on the replay: pnpm backend:test:replay:g13",
  );

  // Every number starts free: an account left by an aborted run would answer as an existing one.
  for (const number of numbers) {
    const left = await userIdByPhone(h, number);
    if (left) await h.call(`/auth/v1/admin/users/${left}`, { method: 'DELETE', admin: true });
  }
  const send = (phone, body = {}) =>
    h.call('/auth/v1/otp', {
      method: 'POST',
      body: { phone: plus(phone), create_user: true, ...body },
    });
  const verifyPhone = (phone, token) =>
    h.call('/auth/v1/verify', { method: 'POST', body: { type: 'sms', phone: plus(phone), token } });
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
    'email + code (sign-up): asking for a code for a new address mails a six-digit code and creates no session',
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
      assert.match(emailToken, /^\d{6}$/);
      assert.match(mail.subject, /FitLog/);
    },
  );
  await check(
    'email + code: a wrong code is refused (403 otp_expired) and the member is not signed in',
    async () => {
      const wrong = await verifyEmail(codeEmail, emailToken === '000000' ? '111111' : '000000');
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
    database_.ageCodes(id, '3 hours');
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
      assert.match(mail.text, /\*\d{6}\*|<strong>\d{6}<\/strong>/);
    },
  );

  // ---- phone and code: sign-up ----
  const signup = nextNumber();
  await check(
    'phone + code (sign-up): a test number is sent a code, answers 200 and gets no session until the code is entered',
    async () => {
      const asked = await send(signup);
      assert.equal(asked.status, 200, brief(asked));
      assert.equal(asked.data?.access_token, undefined);
      h.track(await userIdByPhone(h, signup));
    },
  );
  await check(
    'phone + code: a wrong code is refused (403 otp_expired) with no session',
    async () => {
      const wrong = await verifyPhone(signup, '000000');
      assert.equal(wrong.status, 403, brief(wrong));
      assert.equal(wrong.data?.error_code, 'otp_expired');
      assert.equal(wrong.data?.access_token, undefined);
    },
  );
  await check(
    'phone + code: the resend wait is 60 seconds: a second request is refused with 429 and says how long to wait',
    async () => {
      const second = await send(signup);
      assert.equal(second.status, 429, brief(second));
      assert.equal(second.data?.error_code, 'over_sms_send_rate_limit');
      assert.match(String(second.data?.msg), /\b(?:5\d|60) seconds\b/);
    },
  );
  let phoneToken;
  await check(
    'phone + code: the fixed code signs the new member in, and the phone is marked verified',
    async () => {
      const done = await verifyPhone(signup, code);
      assert.equal(done.status, 200, brief(done));
      assert.ok(done.data.access_token);
      assert.ok(done.data.user.phone_confirmed_at, 'the phone is not marked verified');
      assert.equal(done.data.user.phone, signup);
      assert.equal(done.data.user.email, '');
      phoneToken = done.data.access_token;
    },
  );
  await check(
    'phone + code: a phone-verified member can activate (adult) and is refused under 18 with the profile left unwritten',
    async () => {
      const minor = await activate(phoneToken, yearsAgo(18, 1));
      assert.equal(minor.ok, false, brief(minor));
      assert.match(JSON.stringify(minor.data), /at least 18/);
      const before = await h.call(`/rest/v1/profiles?select=id`, { token: phoneToken });
      assert.deepEqual(before.data, [], 'a refused activation must not write a profile');
      const adult = await activate(phoneToken, yearsAgo(18));
      assert.equal(adult.ok, true, brief(adult));
    },
  );
  // ---- phone and code: sign-in ----
  const existing = nextNumber();
  await check(
    'phone + code (sign-in): an existing member asks for a code and the fixed code signs them in on a new session',
    async () => {
      const created = await h.call('/auth/v1/admin/users', {
        method: 'POST',
        admin: true,
        body: { phone: plus(existing), phone_confirm: true },
      });
      assert.equal(created.ok, true, brief(created));
      h.track(created.data.id);
      const asked = await send(existing);
      assert.equal(asked.status, 200, brief(asked));
      const done = await verifyPhone(existing, code);
      assert.equal(done.status, 200, brief(done));
      assert.equal(done.data.user.id, created.data.id, 'the same member, not a new account');
    },
  );
  await check(
    'phone + code: after the wait, a new code can be requested (the resend works again)',
    async () => {
      const number = nextNumber();
      await send(number);
      h.track(await userIdByPhone(h, number));
      assert.equal((await send(number)).status, 429);
      database_.ageCodes(await userIdByPhone(h, number), '120 seconds');
      assert.equal(
        (await send(number)).status,
        200,
        'the resend is still blocked after the 60 seconds',
      );
    },
  );
  await check(
    'phone + code: asking for a code gives a new and an existing number the same status and no session',
    async () => {
      const fresh = nextNumber();
      const known = nextNumber();
      const made = await h.call('/auth/v1/admin/users', {
        method: 'POST',
        admin: true,
        body: { phone: plus(known), phone_confirm: true },
      });
      h.track(made.data.id);
      const a = await send(fresh);
      h.track(await userIdByPhone(h, fresh));
      const b = await send(known);
      assert.equal(a.status, b.status, `${brief(a)} vs ${brief(b)}`);
      assert.equal(a.data?.access_token, undefined);
      assert.equal(b.data?.access_token, undefined);
    },
  );
  await check(
    'phone + code: sign-in without sign-up is refused for a number with no account (shouldCreateUser false)',
    async () => {
      const none = nextNumber();
      const asked = await send(none, { create_user: false });
      assert.equal(asked.ok, false, brief(asked));
      assert.equal(asked.data?.error_code, 'otp_disabled');
    },
  );

  // ---- phone and password ----
  const withPassword = nextNumber();
  await check('phone + password (sign-up): a password under 12 characters is refused', async () => {
    const weak = await h.call('/auth/v1/signup', {
      method: 'POST',
      body: { phone: plus(withPassword), password: 'aA1!short' },
    });
    assert.equal(weak.status, 422, brief(weak));
    assert.equal(weak.data?.error_code, 'weak_password');
  });
  await check(
    'phone + password (sign-up): the account exists, but cannot sign in by password until the phone is verified',
    async () => {
      const created = await h.call('/auth/v1/signup', {
        method: 'POST',
        body: { phone: plus(withPassword), password: PASSWORD },
      });
      assert.equal(created.status, 200, brief(created));
      assert.equal(created.data?.access_token, undefined);
      h.track(await userIdByPhone(h, withPassword));
      const early = await h.call('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { phone: plus(withPassword), password: PASSWORD },
      });
      assert.equal(early.status, 400, brief(early));
      assert.equal(early.data?.error_code, 'phone_not_confirmed');
    },
  );
  await check(
    'phone + password: once the phone is verified by code, the password signs in; a wrong password does not',
    async () => {
      const verified = await verifyPhone(withPassword, code);
      assert.equal(verified.status, 200, brief(verified));
      const ok = await h.call('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { phone: plus(withPassword), password: PASSWORD },
      });
      assert.equal(ok.status, 200, brief(ok));
      assert.equal(ok.data.user.phone, withPassword);
      const wrong = await h.call('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { phone: plus(withPassword), password: `${PASSWORD}x` },
      });
      assert.equal(wrong.status, 400, brief(wrong));
      assert.equal(wrong.data?.error_code, 'invalid_credentials');
    },
  );
  await check(
    'phone + password: signing up again with a number that has an account answers like a new sign-up and never signs anyone in',
    async () => {
      const again = await h.call('/auth/v1/signup', {
        method: 'POST',
        body: { phone: plus(withPassword), password: NEW_PASSWORD },
      });
      assert.equal(again.status, 200, brief(again));
      assert.equal(again.data?.access_token, undefined);
      const still = await h.call('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { phone: plus(withPassword), password: NEW_PASSWORD },
      });
      assert.equal(
        still.status,
        400,
        "the second sign-up must not change the first account's password",
      );
    },
  );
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
