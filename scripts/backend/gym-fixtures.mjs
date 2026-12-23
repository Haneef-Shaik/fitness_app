import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brief } from './identity-harness.mjs';
import { purgeGym } from './gym-harness.mjs';
import { LOCAL_API_URL, REPO_ROOT, localDatabase, psqlFailure } from './local-stack.mjs';

// Synthetic gyms, staff, members and ledgers for the G16.api suites (verify-gym-tenancy, -roles, -jobs). Every account is
// an example.invalid address made by the identity harness and removed by it; every gym is purged by `purgeGyms`.

export const PERMISSIONS = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/gym-permissions.v1.json', import.meta.url),
    'utf8',
  ),
);
export const ROLES = PERMISSIONS.roles;
export const STAFF_ROLES = PERMISSIONS.roleValues;

const localDate = (offsetDays = 0, zone = 'Asia/Kolkata') => {
  const day = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(day);
};
export const today = (offset = 0) => localDate(offset);
export const message = (result) => result.data?.message ?? '';
/** Whether a response reached the permission decision: 403 is a refusal, a scope-404 says the gym does not exist, a rule refusal or success passed the gate, and anything else is an error. */
export function gate(result) {
  if (result.status === 403) return 'forbidden';
  if (result.status === 404 && /Gym record not found/.test(message(result))) return 'not_found';
  // The member-training core reports a stale base version as errcode 40001, which PostgREST answers with 500: a rule refusal
  // after the permission decision (a request to that lane to map it is in the G16.api handoff).
  if (result.status === 500 && result.data?.code === '40001') return 'passed';
  // A server error, a missing session or "no such function" never reached the permission decision.
  if (
    /^PGRST/.test(result.data?.code ?? '') ||
    ![200, 201, 204, 400, 404, 409, 413, 422].includes(result.status)
  )
    return 'error';
  return 'passed';
}

export async function noticeVersions(h) {
  const list = await h.call(
    '/rest/v1/notice_versions?select=notice,version,published_at&order=published_at.desc,version.desc',
  );
  assert.equal(list.status, 200, brief(list));
  return {
    terms: list.data.find((row) => row.notice === 'terms').version,
    privacy: list.data.find((row) => row.notice === 'privacy').version,
  };
}

/** A confirmed, activated adult account with a session token. */
export async function activeAccount(h, label, notices) {
  const account = await h.confirmedAccount(label);
  const token = await h.token(account);
  const out = await h.rpc(
    'complete_onboarding_v1',
    {
      p_name: `Gym fixture ${label}`,
      p_dob: '1990-05-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: 'en',
      p_terms: notices.terms,
      p_privacy: notices.privacy,
    },
    token,
  );
  assert.equal(out.ok, true, `Activating ${label} failed: ${brief(out)}`);
  return { ...account, token };
}

// Every gym command names the account that queued it (G17.owner, decision D16); the server refuses one that names another.
export const gymCmd = (h, user, gymId, kind, payload, id = randomUUID(), ownerId = user.id) =>
  h.rpc('gym_command_v1', { p_command: { id, gymId, ownerId, kind, payload } }, user.token);
export const adminCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_admin_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const freezeCmd = (
  h,
  user,
  gymId,
  kind,
  payload,
  { preview = false, id = randomUUID() } = {},
) =>
  h.rpc(
    preview ? 'freeze_preview_v1' : 'freeze_command_v1',
    { p_command: { id, gymId, kind, payload } },
    user.token,
  );
export const jobCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_job_enqueue_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export function ok(result, what = 'request') {
  assert.equal(result.ok, true, `${what} failed: ${brief(result)} ${message(result)}`);
  return result.data;
}

const admin = (h, path, options = {}) => h.call(path, { admin: true, ...options });
export async function createGym(h, owner, gyms) {
  const gymId = randomUUID();
  gyms.push(gymId);
  ok(
    await gymCmd(h, owner, gymId, 'gym.create', {
      code: `G${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
      name: 'Disposable tenancy fixture',
      timezone: 'Asia/Kolkata',
    }),
    'gym.create',
  );
  return gymId;
}
/** Grants a role directly with the service role: the suites that test the staff API itself use that API instead. */
export async function grantRole(h, gymId, user, role) {
  return ok(
    await admin(h, '/rest/v1/gym_roles', {
      method: 'POST',
      body: { gym_id: gymId, user_id: user.id, role },
    }),
    `grant ${role}`,
  );
}
export async function revision(h, memberId) {
  const row = await admin(h, `/rest/v1/gym_members?id=eq.${memberId}&select=revision`);
  return row.data[0].revision;
}
export async function addMember(h, gymId, staff, name = 'Fixture adult') {
  const memberId = randomUUID();
  ok(
    await gymCmd(h, staff, gymId, 'member.save', {
      memberId,
      name,
      ageStatus: 'adult',
      joinedOn: today(-30),
      noticeVersion: 'dev',
    }),
    'member.save',
  );
  return memberId;
}
export async function linkMember(h, memberId, user) {
  ok(
    await admin(h, `/rest/v1/gym_members?id=eq.${memberId}`, {
      method: 'PATCH',
      body: { linked_user_id: user.id },
    }),
    'link member',
  );
}

/** One plan, one sold term, a payment with its receipt and allocation, a refund, a waiver, a visit and a pending freeze for a member. */
export async function seedLedger(h, gymId, owner, memberId, planId = null) {
  const out = { memberId };
  let version = 1;
  if (planId === null) {
    planId = randomUUID();
    ok(
      await gymCmd(h, owner, gymId, 'plan.save', {
        planId,
        baseVersion: 0,
        code: 'MONTH',
        name: 'One month',
        durationValue: 1,
        durationUnit: 'months',
        feePaise: 100000,
        freezeDays: 7,
      }),
      'plan.save',
    );
  } else
    version = (
      await admin(h, `/rest/v1/gym_plans?id=eq.${planId}&select=version&order=version.desc&limit=1`)
    ).data[0].version;
  Object.assign(out, { planId, planVersion: version });
  out.membershipId = randomUUID();
  ok(
    await gymCmd(h, owner, gymId, 'membership.issue', {
      memberId,
      expectedRevision: await revision(h, memberId),
      planId,
      planVersion: version,
      membershipId: out.membershipId,
      startsOn: today(-5),
    }),
    'membership.issue',
  );
  out.paymentId = randomUUID();
  ok(
    await gymCmd(h, owner, gymId, 'payment.record', {
      memberId,
      expectedRevision: await revision(h, memberId),
      paymentId: out.paymentId,
      amountPaise: 120000,
      method: 'cash',
      receivedAt: new Date().toISOString(),
      reference: '',
    }),
    'payment.record',
  );
  ok(
    await gymCmd(h, owner, gymId, 'payment.refund', {
      memberId,
      expectedRevision: await revision(h, memberId),
      paymentId: out.paymentId,
      amountPaise: 15000,
      principalStartPaise: 105000,
      reason: 'Fixture refund',
      method: 'cash',
      reference: 'TEST',
      occurredAt: new Date().toISOString(),
    }),
    'payment.refund',
  );
  out.chargeId = (
    await admin(h, `/rest/v1/gym_charges?gym_id=eq.${gymId}&member_id=eq.${memberId}&select=id`)
  ).data[0].id;
  ok(
    await gymCmd(h, owner, gymId, 'charge.waive', {
      memberId,
      expectedRevision: await revision(h, memberId),
      chargeId: out.chargeId,
      amountPaise: 20000,
      reason: 'Fixture waiver',
    }),
    'charge.waive',
  );
  out.visitId = randomUUID();
  ok(
    await gymCmd(h, owner, gymId, 'visit.record', {
      memberId,
      visitId: out.visitId,
      occurredAt: new Date().toISOString(),
    }),
    'visit.record',
  );
  out.freezeId = randomUUID();
  ok(
    await freezeCmd(h, owner, gymId, 'request', {
      memberId,
      freezeId: out.freezeId,
      membershipId: out.membershipId,
      startsOn: today(1),
      endsOn: today(3),
      reason: 'Fixture freeze',
    }),
    'freeze request',
  );
  return out;
}

/** The request arguments each gym RPC takes, so a check that expects a refusal is not answered by "no such function". */
export function rpcArgs(name) {
  const uuid = () => randomUUID();
  const command = { p_command: { id: uuid(), gymId: uuid(), kind: 'member.save', payload: {} } };
  const table = {
    gym_account_v1: { p_gym: uuid(), p_member: uuid() },
    gym_dashboard_v1: { p_gym: uuid() },
    gym_staff_list_v1: { p_gym: uuid() },
    gym_jobs_v1: { p_gym: uuid() },
    gym_job_get_v1: { p_gym: uuid(), p_job: uuid() },
    gym_register_v1: { p_gym: uuid(), p_query: {} },
    gym_import_get_v1: { p_gym: uuid(), p_batch: uuid() },
    gym_request_preview_v1: { p_gym: uuid(), p_request: uuid() },
    gym_export_list_v1: { p_gym: uuid() },
    gym_export_get_v1: { p_gym: uuid(), p_export: uuid() },
    gym_export_file_v1: { p_gym: uuid(), p_export: uuid(), p_file: 'gyms.csv' },
    gym_offboard_preview_v1: { p_gym: uuid() },
    gym_retention_run_v1: { p_gym: uuid() },
    gym_exports_purge_v1: {},
    gym_retention_sweep_v1: {},
    gym_workspaces_v1: {},
    gym_my_invites_v1: {},
    gym_staff_claim_v1: { p_invite: uuid() },
    gym_invite_lookup_v1: { p_token: 'ABCD-EFGH-JKLM' },
    gym_invite_claim_v1: { p_token: 'ABCD-EFGH-JKLM', p_notice: 'v1' },
    gym_unlink_v1: { p_gym: uuid() },
    gym_join_request_v1: { p_token: 'ABCD-EFGH-JKLM', p_notice: 'v1', p_share_email: false },
    gym_join_status_v1: {},
    gym_join_withdraw_v1: { p_request: uuid() },
    gym_join_requests_v1: { p_gym: uuid() },
    gym_join_command_v1: { p_command: { id: uuid(), gymId: uuid(), kind: 'join.decline' } },
    gym_utility_set_v1: { p_gym: uuid(), p_enabled: false },
    gym_poster_v1: { p_gym: uuid() },
    gym_visits_v1: { p_gym: uuid() },
    gym_my_visits_v1: { p_gym: uuid() },
    gym_visit_import_preview_v1: { p_gym: uuid(), p_device: 'suite', p_rows: [] },
    gym_alert_command_v1: { p_command: {} },
    gym_alert_precision_v1: { p_gym: uuid() },
    gym_alert_sweep_v1: { p_gym: uuid() },
    gym_calls_v1: { p_gym: uuid() },
    gym_coverage_v1: { p_gym: uuid() },
    gym_renewal_reminders_v1: { p_gym: uuid() },
    gym_renewal_sweep_v1: { p_gym: uuid() },
    gym_programme_templates_v1: { p_gym: uuid() },
    gym_programme_template_v1: { p_gym: uuid(), p_template: uuid() },
    gym_offers_v1: { p_gym: uuid() },
    gym_offer_preview_staff_v1: {
      p_gym: uuid(),
      p_member: uuid(),
      p_template: uuid(),
      p_version: 1,
    },
    gym_challenge_command_v1: { p_command: {} },
    gym_challenge_member_v1: { p_command: {} },
    gym_challenge_standings_v1: { p_gym: uuid(), p_challenge: uuid() },
    gym_challenges_v1: { p_gym: uuid() },
    gym_my_referrals_v1: { p_gym: uuid() },
    gym_my_streak_v1: { p_gym: uuid() },
    gym_referral_command_v1: { p_command: {} },
    gym_referrals_v1: { p_gym: uuid() },
    job_claim_v1: { p_worker: 'suite' },
    job_complete_v1: { p_job: uuid(), p_worker: 'suite' },
    job_fail_v1: { p_job: uuid(), p_worker: 'suite', p_error_code: 'SUITE' },
  };
  return table[name] ?? command;
}

/**
 * Removes every disposable gym, children first. Gyms are closed two years ago first, which is what lets their append-only
 * audit and job-attempt rows go (one-year retention). Jobs live in the private schema, so they leave through psql on the
 * checked target. Problems are reported by name; none is swallowed.
 */
export async function purgeGyms(h, gyms, options = {}) {
  const problems = [];
  if (!gyms.length) return problems;
  const aged = new Date(Date.now() - 2 * 366 * 86_400_000).toISOString();
  const list = gyms.map((id) => `'${id}'`).join(',');
  const db = localDatabase({
    projectDir: options.projectDir ?? REPO_ROOT,
    expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
  });
  // One transaction per call: the lifecycle mark lets the close pass for a gym that was already offboarded (read-only).
  const closing = db.psql([
    '-q',
    '-c',
    gyms
      .map(
        (id) =>
          `insert into private.gym_lifecycle_marks(gym_id,xid) values('${id}',pg_current_xact_id()) on conflict do nothing; update public.gyms set closed_at='${aged}' where id='${id}'`,
      )
      .concat('delete from private.gym_lifecycle_marks where xid=pg_current_xact_id()')
      .join('; '),
  ]);
  if (closing.status !== 0) problems.push(`gyms (close: ${psqlFailure(closing)})`);
  const jobs = db.psql([
    '-q',
    '-c',
    `delete from private.gym_link_events where gym_id in (${list}); delete from private.gym_export_downloads where gym_id in (${list}); delete from private.gym_exports where gym_id in (${list}); delete from private.gym_erasure_requests where gym_id in (${list}); delete from private.job_operations where gym_id in (${list}); delete from private.job_attempts where job_id in (select id from private.jobs where gym_id in (${list})); delete from private.jobs where gym_id in (${list})`,
  ]);
  if (jobs.status !== 0) problems.push(`jobs (${psqlFailure(jobs)})`);
  // The seeded retention schedule keeps every ledger row (DEC-04 is open). The fixture gyms were closed two years ago above, so
  // their ledger rows are removed in ONE transaction that sets a zero period, deletes, and puts the original back before it
  // commits: no other session ever sees the changed period, and a killed process rolls all of it back.
  const ledger = [
    'gym_correction_groups',
    'gym_allocations',
    'gym_principal_events',
    'gym_receipts',
    'gym_charge_adjustments',
    'gym_payments',
    'gym_receipt_counters',
    'gym_charges',
  ];
  const removal = db.psql([
    '-q',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    [
      'begin',
      "create temp table fixture_period on commit drop as select retain_months from private.retention_schedule where kind='gym_ledger'",
      "update private.retention_schedule set retain_months=0 where kind='gym_ledger'",
      ...ledger.map((table) => `delete from public.${table} where gym_id in (${list})`),
      "update private.retention_schedule set retain_months=(select retain_months from fixture_period) where kind='gym_ledger'",
      'commit',
    ].join('; '),
  ]);
  if (removal.status !== 0) problems.push(`ledger rows (${psqlFailure(removal)})`);
  for (const gymId of gyms) {
    const out = await purgeGym((path, o) => h.call(path, o), gymId);
    problems.push(...out.map((name) => `${name} (${gymId})`));
  }
  return problems;
}
