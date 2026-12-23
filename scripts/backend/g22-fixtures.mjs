import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { activeAccount, addMember, gymCmd, message, ok, revision, today } from './gym-fixtures.mjs';
import { issueTerm, nextPhone } from './g17-fixtures.mjs';
import { addDays, localDateOf, noonOn } from './g19-fixtures.mjs';

// Helpers for the G22.api suites (verify-gym-challenges, -streaks, -referrals, -challenge-privacy). Everything is synthetic:
// example.invalid accounts, made-up names and register numbers from the harness counter. Nothing here prints a phone number, a token or
// a referral code. Every date is computed in the gym's zone (Asia/Kolkata), and every "today" visit is placed at noon of a past date, so
// no check depends on the hour the suite runs at.

export { addDays, localDateOf, noonOn };
export const day = (offset) => today(offset);
export const mondayOf = (date) => {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
};
/** An instant at a gym-local clock time. */
export const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`).toISOString();

const call =
  (name) =>
  (h, user, gymId, kind, payload = {}, id = randomUUID()) =>
    h.rpc(name, { p_command: { id, gymId, kind, payload } }, user.token);
export const challengeCmd = call('gym_challenge_command_v1');
export const memberCmd = call('gym_challenge_member_v1');
export const referralCmd = call('gym_referral_command_v1');
export const challengesOf = (h, user, gymId) =>
  h.rpc('gym_challenges_v1', { p_gym: gymId }, user.token);
export const standingsOf = (h, user, gymId, challengeId) =>
  h.rpc('gym_challenge_standings_v1', { p_gym: gymId, p_challenge: challengeId }, user.token);
export const streakOf = (h, user, gymId) => h.rpc('gym_my_streak_v1', { p_gym: gymId }, user.token);
export const myReferralsOf = (h, user, gymId) =>
  h.rpc('gym_my_referrals_v1', { p_gym: gymId }, user.token);
export const referralsOf = (h, user, gymId) =>
  h.rpc('gym_referrals_v1', { p_gym: gymId }, user.token);

/** A refusal is exactly this status, and this hint or SQLSTATE; anything else (including success) fails. */
export function refused(result, status, expected, what = 'request') {
  assert.equal(result.ok, false, `${what} must be refused`);
  assert.equal(
    result.status,
    status,
    `${what}: ${result.status} ${message(result)} ${result.data?.hint ?? ''}`,
  );
  const seen = [result.data?.hint, result.data?.code, message(result)];
  const hit =
    expected instanceof RegExp ? seen.some((s) => expected.test(s ?? '')) : seen.includes(expected);
  assert.ok(hit, `${what}: expected ${expected}, got ${seen.join(' | ')}`);
}

/**
 * A register row linked to its own active account, with a term covering today. The link is written directly (service role), so there are
 * no link events and eligibility reads the current flag at every occurrence time. `accountName` is what the account typed at sign-up;
 * `registerName` is what a staff member typed, which no member-facing answer may carry.
 */
export async function player(
  h,
  sql,
  owner,
  gymId,
  notices,
  {
    plan,
    accountName = 'Gym Player',
    registerName = 'Register fixture',
    startsOn = day(-90),
    link = true,
    phone = false,
    email,
    ageStatus = 'adult',
  } = {},
) {
  const memberId = randomUUID();
  const number = phone ? nextPhone() : undefined;
  ok(
    await gymCmd(h, owner, gymId, 'member.save', {
      memberId,
      name: registerName,
      ...(number ? { phone: number } : {}),
      ...(email ? { email } : {}),
      ageStatus,
      joinedOn: startsOn ?? day(-90),
      noticeVersion: 'dev',
    }),
    'member.save',
  );
  let user = null;
  if (link) {
    user = await activeAccount(h, `p${randomUUID().slice(0, 8)}`, notices);
    sql(
      `update public.profiles set display_name='${accountName.replaceAll("'", "''")}' where id='${user.id}'`,
    );
    sql(`update public.gym_members set linked_user_id='${user.id}' where id='${memberId}'`);
  }
  if (plan && startsOn) await termFor(h, owner, gymId, memberId, plan, startsOn);
  return { memberId, user, phone: number };
}
export async function termFor(h, owner, gymId, memberId, plan, startsOn) {
  const t = await issueTerm(h, owner, gymId, memberId, plan, startsOn);
  ok(t.out, 'membership.issue');
  return t.membershipId;
}
export { addMember, revision };

let serial = 0;
/** Staff-verified visits through the device import, one per instant. */
export async function visits(h, sql, staff, gymId, memberId, instants) {
  const number = Number(sql(`select number from public.gym_members where id='${memberId}'`));
  serial += 1;
  const run = `g22-${serial}-${randomUUID().slice(0, 8)}`;
  const out = ok(
    await gymCmd(h, staff, gymId, 'visit.import', {
      deviceId: 'door-g22',
      rows: instants.map((occurredAt, i) => ({
        externalEventId: `${run}-${i}`,
        memberNumber: number,
        occurredAt,
      })),
    }),
    'visit.import',
  );
  // A skipped row would answer success too, and a check that "a visit does not count" would then prove nothing.
  assert.equal(out.created, instants.length, 'every imported visit was stored');
}
export const visitsOn = (h, sql, staff, gymId, memberId, dates) =>
  visits(h, sql, staff, gymId, memberId, dates.map(noonOn));

export async function createChallenge(h, staff, gymId, payload = {}) {
  const challengeId = randomUUID();
  const out = ok(
    await challengeCmd(h, staff, gymId, 'challenge.create', { challengeId, ...payload }),
    'challenge.create',
  );
  return { challengeId, ...out };
}
export const join = async (h, user, gymId, challengeId, extra = {}) =>
  ok(
    await memberCmd(h, user, gymId, 'challenge.join', {
      challengeId,
      noticeVersion: 'dev',
      ...extra,
    }),
    'challenge.join',
  );
export const leave = async (h, user, gymId, challengeId) =>
  ok(await memberCmd(h, user, gymId, 'challenge.leave', { challengeId }), 'challenge.leave');

/** Closes every open challenge of a gym, so a check never runs into the limit of five that earlier checks opened. */
export function closeOpen(sql, gymId, userId) {
  sql(
    `update private.gym_challenges set closed_at=now(),closed_by='${userId}' where gym_id='${gymId}' and closed_at is null`,
  );
}

/**
 * Moves the newest enrolment event of one member to another instant. The events are append-only for every role, so the fixture skips the
 * triggers inside ONE statement batch on the disposable replay.
 */
export function ageEvent(sql, challengeId, memberId, instant) {
  sql(
    `set session_replication_role=replica; update private.gym_challenge_events set created_at='${instant}' where seq=(select max(seq) from private.gym_challenge_events where challenge_id='${challengeId}' and member_id='${memberId}'); set session_replication_role=origin`,
  );
}
/** Moves a challenge's dates (the API refuses to create a challenge that has ended, and nothing edits one). */
export function setDates(sql, challengeId, startsOn, endsOn) {
  sql(
    `set session_replication_role=replica; update private.gym_challenges set starts_on='${startsOn}',ends_on='${endsOn}' where id='${challengeId}'; set session_replication_role=origin`,
  );
}
/** Joins and then moves the opt-in instant. */
export async function joinAt(h, sql, p, gymId, challengeId, instant, extra = {}) {
  await join(h, p.user, gymId, challengeId, extra);
  ageEvent(sql, challengeId, p.memberId, instant);
}

/** The standings at an injected instant, through the private core (no signed-in role can call it). */
export const standingsAt = (sql, gymId, challengeId, instant, viewer = null, staff = true) =>
  JSON.parse(
    sql(
      `select private.challenge_standings('${gymId}','${challengeId}',${viewer ? `'${viewer}'` : 'null'},${staff},'${instant}')`,
    ),
  );
export const streakAt = (sql, gymId, memberId, instant) =>
  JSON.parse(sql(`select private.streak_view('${gymId}','${memberId}','${instant}')`));
export const freezeAt = (sql, gymId, memberId, week, instant) =>
  JSON.parse(sql(`select private.streak_freeze('${gymId}','${memberId}','${week}','${instant}')`));
/** The same, expecting the named refusal (psql prints the hint on its own line). */
export function freezeRefusedAt(sql, gymId, memberId, week, instant, hint) {
  const err = sql.fails(
    `select private.streak_freeze('${gymId}','${memberId}','${week}','${instant}')`,
  );
  assert.match(err, new RegExp(`HINT:\\s+${hint}\\b`), err.split('\n')[0]);
}

export const rowFor = (board, memberId) => board.rows.find((r) => r.memberId === memberId);
export const keys = (value) => Object.keys(value).sort();
