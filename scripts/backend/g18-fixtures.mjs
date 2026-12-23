import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { REPO_ROOT, localDatabase, LOCAL_API_URL } from './local-stack.mjs';
import { ok } from './gym-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';

// Helpers for the G18.api suites (verify-gym-link, verify-gym-messages). Everything is synthetic: example.invalid accounts, made-up
// names and made-up numbers. Nothing here prints a code or a token.

/** A psql helper on the target: `sql(text)` returns the trimmed -At output and throws on an error. */
export function sqlOn(options) {
  const db = localDatabase({
    projectDir: options.projectDir ?? REPO_ROOT,
    expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
  });
  const sql = (text) => {
    const out = db.psql(['-At', '-c', text]);
    assert.equal(out.status, 0, out.stderr);
    return (out.stdout ?? '').trim();
  };
  sql.fails = (text) => {
    const out = db.psql(['-At', '-c', text]);
    assert.notEqual(out.status, 0, `expected the statement to fail: ${text}`);
    return out.stderr ?? '';
  };
  return sql;
}

export const yearsAgo = (years, extraDays = 0) => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + extraDays);
  return date.toISOString().slice(0, 10);
};

/**
 * An account that holds a phone number (verified or not), made through the admin API, signed in by EMAIL and password (there is no
 * sign-in by mobile number, OD23-PH), then onboarded. A verified number is what the gym claim route reads.
 */
export async function adminPhoneAccount(
  h,
  notices,
  {
    phone = nextPhone(),
    confirmed = true,
    dob = '1990-05-01',
    onboard = true,
    name = 'Phone fixture',
  } = {},
) {
  const email = h.email('phoned');
  const password = `${randomUUID()}aA1!`;
  const created = await h.call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { email, email_confirm: true, phone, phone_confirm: confirmed, password },
  });
  assert.equal(created.ok, true, brief(created));
  h.track(created.data.id);
  const login = await h.signIn(email, password);
  assert.equal(login.ok, true, brief(login));
  const token = login.data.access_token;
  if (onboard && dob) {
    const out = await h.rpc(
      'complete_onboarding_v1',
      {
        p_name: name,
        p_dob: dob,
        p_timezone: 'Asia/Kolkata',
        p_locale: 'en',
        p_terms: notices.terms,
        p_privacy: notices.privacy,
      },
      token,
    );
    assert.equal(out.ok, true, `onboarding failed: ${brief(out)}`);
  }
  return { id: created.data.id, token, phone, email, password };
}

/** An adult profile that bypasses onboarding's age check, for the refusal of a minor: the claim must not trust onboarding alone. */
export async function minorAccount(h, sql, notices, phone = nextPhone()) {
  const account = await adminPhoneAccount(h, notices, { phone, onboard: false });
  sql(
    `insert into public.profiles(id,display_name,date_of_birth,terms_version,privacy_version,onboarding_complete) values('${account.id}','Minor fixture','${yearsAgo(15)}','${notices.terms}','${notices.privacy}',true)`,
  );
  return account;
}

export const adminRpc = (h, name, body) =>
  h.call(`/rest/v1/rpc/${name}`, { method: 'POST', admin: true, body });
export const invitePreview = (h, user, gymId, memberId) =>
  h.rpc('gym_invite_preview_staff_v1', { p_gym: gymId, p_member: memberId }, user.token);
export const inviteCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_invite_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const claim = (h, user, token, notice = 'dev') =>
  h.rpc('gym_invite_claim_v1', { p_token: token, p_notice: notice }, user.token);

/**
 * Previews and sends one invite for a register row, then runs the capturing test provider once and reads the code it captured. The
 * code is returned to the test only; nothing prints it. `scenario` lets a test send through an ambiguous provider.
 */
export async function sendInvite(
  h,
  sql,
  staff,
  gymId,
  memberId,
  { inviteId = randomUUID(), notice = 'dev', dispatch = true } = {},
) {
  const preview = ok(await invitePreview(h, staff, gymId, memberId), 'invite preview');
  assert.equal(preview.eligible, true, `not eligible: ${JSON.stringify(preview.blockers)}`);
  const out = await inviteCmd(h, staff, gymId, 'invite.send', {
    memberId,
    inviteId,
    expectedRevision: preview.expectedRevision,
    previewHash: preview.previewHash,
    noticeVersion: notice,
  });
  const sent = ok(out, 'invite.send');
  let code = null;
  if (dispatch) {
    ok(
      await adminRpc(h, 'message_dispatch_test_v1', {
        p_worker: 'g18-suite',
        p_limit: 50,
        p_scenario: 'accept',
      }),
      'dispatch',
    );
    code = capturedCode(sql, sent.messageId);
  }
  return { inviteId, sent, preview, code };
}

/** The invite code in the body the test provider captured for a message; null when nothing was captured. */
export function capturedCode(sql, messageId) {
  const body = sql(
    `select c.body from private.test_provider_messages c join private.message_dispatches d on d.dispatch_id=c.dispatch_id where d.id='${messageId}'`,
  );
  return /\b([A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4})\b/.exec(body)?.[1] ?? null;
}
