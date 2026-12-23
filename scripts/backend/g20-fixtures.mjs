import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ok, gymCmd, today } from './gym-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import { adminRpc } from './g18-fixtures.mjs';
import { addDays, localDateOf } from './g19-fixtures.mjs';

// Helpers for the G20.api suites (verify-gym-renewals, verify-gym-retention, verify-gym-retention-privacy). Everything is synthetic:
// example.invalid accounts, made-up names, register numbers from the harness counter and the capturing test provider. Nothing here
// prints a phone number, a token or a code.

export { addDays, localDateOf };

/** A gym in a given time zone (the shared helper always makes an Asia/Kolkata one). */
export async function createGymIn(h, owner, gyms, timezone, name = 'Retention fixture gym') {
  const gymId = randomUUID();
  gyms.push(gymId);
  ok(
    await gymCmd(h, owner, gymId, 'gym.create', {
      code: `G${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
      name,
      timezone,
    }),
    'gym.create',
  );
  return gymId;
}

/** Settings of a gym through the owner's administration command (coverage mode, opening days). */
export async function setGym(h, owner, gymId, sql, fields) {
  const revision = Number(sql(`select revision from public.gyms where id='${gymId}'`));
  return ok(
    await h.rpc(
      'gym_admin_command_v1',
      {
        p_command: {
          id: randomUUID(),
          gymId,
          kind: 'gym.update',
          payload: { expectedRevision: revision, ...fields },
        },
      },
      owner.token,
    ),
    'gym.update',
  );
}

/** A register row with a phone (so a reminder has somewhere to go) and, optionally, none. */
export async function memberWith(
  h,
  staff,
  gymId,
  { name = 'Reminder fixture', phone = true } = {},
) {
  const memberId = randomUUID();
  const number = phone ? nextPhone() : undefined;
  ok(
    await gymCmd(h, staff, gymId, 'member.save', {
      memberId,
      name,
      ...(number ? { phone: number } : {}),
      ageStatus: 'adult',
      joinedOn: today(-90),
      noticeVersion: 'dev',
    }),
    'member.save',
  );
  return { memberId, phone: number };
}

export const sweepRenewals = (h, gymId, now) =>
  adminRpc(h, 'gym_renewal_sweep_v1', { p_now: now, p_gym: gymId });
export const sweepAlerts = (h, gymId, now) =>
  adminRpc(h, 'gym_alert_sweep_v1', { p_now: now, p_gym: gymId });
export const remindersOf = (h, user, gymId, member = null) =>
  h.rpc('gym_renewal_reminders_v1', { p_gym: gymId, p_member: member }, user.token);
export const callsOf = (h, user, gymId) => h.rpc('gym_calls_v1', { p_gym: gymId }, user.token);
export const coverageOf = (h, user, gymId, days = 14) =>
  h.rpc('gym_coverage_v1', { p_gym: gymId, p_days: days }, user.token);
export const precisionOf = (h, user, gymId, from = null, to = null) =>
  h.rpc('gym_alert_precision_v1', { p_gym: gymId, p_from: from, p_to: to }, user.token);
export const alertCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_alert_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);

/** The key of one reminder: gym / member / membership / purpose / offset. */
export const reminderKey = (gym, member, membership, offset) =>
  `${gym}/${member}/${membership}/renewal/${offset}`;

/** Rows of a query as parsed JSON (the query must be a plain select). */
export const rowsOf = (sql, text) =>
  JSON.parse(sql(`select coalesce(json_agg(t),'[]'::json) from (${text}) t`));

export const dispatchOf = (sql, key) =>
  rowsOf(
    sql,
    `select d.status,d.reason,d.run_after,d.body,d.purpose,d.recipient_source,d.attempts,t.class from private.message_dispatches d join private.message_templates t on t.purpose=d.purpose and t.language=d.template_language and t.version=d.template_version where d.logical_key='${key}'`,
  );
export const captures = (sql, key) =>
  Number(
    sql(
      `select count(*) from private.test_provider_messages c join private.message_dispatches d on d.dispatch_id=c.dispatch_id where d.logical_key='${key}'`,
    ),
  );

/** A time zone whose local hour right now lies in [from, to] (inclusive), chosen at run time so the real clock decides, not the test. */
export function zoneWithHour(sql, from, to) {
  const name = sql(
    `select name from pg_timezone_names where name ~ '^(Africa|America|Asia|Australia|Europe|Pacific)/[A-Za-z_]+$' and extract(hour from now() at time zone name) between ${from} and ${to} order by name limit 1`,
  );
  assert.ok(name, `no time zone has a local hour in ${from}..${to} right now`);
  return name;
}
/** The UTC instant of a local date and clock time in a zone. */
export const instantAt = (sql, date, time, zone) =>
  new Date(
    sql(`select ((timestamp '${date} ${time}') at time zone '${zone}')::text`),
  ).toISOString();

/** A plan of `days` days and one term starting `startsOn`; returns the membership id. */
export async function termOf(h, owner, gymId, memberId, planId, startsOn, options = {}) {
  const { issueTerm } = await import('./g17-fixtures.mjs');
  const t = await issueTerm(h, owner, gymId, memberId, planId, startsOn, options);
  ok(t.out, 'membership.issue');
  return t.membershipId;
}

/** The last seven open dates before `today` for the given opening days (0 is Sunday), newest last. The reference the suites compare with. */
export function lastOpenDates(todayDate, openingDays, count = 7) {
  const out = [];
  let d = todayDate;
  for (let i = 0; i < 400 && out.length < count; i += 1) {
    d = addDays(d, -1);
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (openingDays.includes(dow)) out.unshift(d);
  }
  return out;
}
/** The Monday on or before a date. */
export const mondayOf = (date) => {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
};
