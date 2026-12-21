import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { LOCAL_API_URL, REPO_ROOT, localDatabase } from './local-stack.mjs';
import { ok, today } from './gym-fixtures.mjs';
import { issueTerm, nextPhone, savePlan } from './g17-fixtures.mjs';
import { adminPhoneAccount, claim, sendInvite } from './g18-fixtures.mjs';

// Helpers for the G19.api suites (verify-gym-visits, verify-gym-visit-history, verify-gym-visit-eligibility). Everything is synthetic:
// example.invalid accounts, made-up names, register numbers from the harness's own counter and the capturing test provider.
// Nothing here prints a poster, a token or a code.

export const ZONE = 'Asia/Kolkata';
const HOUR = 3_600_000;
export const hoursAgo = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
export const minutesFromNow = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
/** The gym-local date (YYYY-MM-DD) of an instant, in the gym's zone. */
export const localDateOf = (instant, zone = ZONE) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(instant));
/** The date `days` after a YYYY-MM-DD date (calendar arithmetic, no time zone involved). */
export const addDays = (date, days) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
/** A UTC instant that is noon at the gym on a local date, so the local date can never be misread near midnight. */
export const noonOn = (date) => new Date(`${date}T06:30:00Z`).toISOString();

/** Every key a member may see on one entry of gym_my_visits_v1 (decided, pinned by the suites). */
export const MY_VISIT_KEYS = [
  'counted',
  'eligibilityVersion',
  'eligible',
  'id',
  'localDate',
  'occurredAt',
  'reasons',
  'receivedAt',
  'review',
  'source',
  'verification',
];
/** Every key of a self check-in answer. */
export const CHECKIN_KEYS = [
  'counted',
  'duplicate',
  'eligibilityVersion',
  'eligible',
  'eventId',
  'localDate',
  'occurredAt',
  'reasons',
  'verification',
  'visitId',
];

export const checkin = (h, user, gymId, payload, id = randomUUID(), kind = 'visit.checkin') =>
  h.rpc('gym_checkin_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const posterCmd = (h, user, gymId, kind, payload = {}, id = randomUUID()) =>
  h.rpc('gym_poster_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const posterOf = (h, user, gymId) => h.rpc('gym_poster_v1', { p_gym: gymId }, user.token);
export const myVisits = (h, user, gymId, limit = 100) =>
  h.rpc('gym_my_visits_v1', { p_gym: gymId, p_limit: limit }, user.token);
export const staffVisits = (h, user, gymId, args = {}) =>
  h.rpc(
    'gym_visits_v1',
    {
      p_gym: gymId,
      p_member: args.member ?? null,
      p_status: args.status ?? null,
      p_from: args.from ?? null,
      p_to: args.to ?? null,
      p_limit: args.limit ?? 200,
    },
    user.token,
  );
export const importPreview = (h, user, gymId, device, rows) =>
  h.rpc(
    'gym_visit_import_preview_v1',
    { p_gym: gymId, p_device: device, p_rows: rows },
    user.token,
  );

/** The body of a self check-in that should count: a valid poster, inside the band, now. */
export const goodCheckin = (poster, extra = {}) => ({
  visitId: randomUUID(),
  occurredAt: new Date().toISOString(),
  clientNow: new Date().toISOString(),
  poster,
  locationBand: 'inside',
  ...extra,
});

/** A plan that sells a term of `days` days; returns its id. */
export const daysPlan = (h, owner, gymId, days = 30) =>
  savePlan(h, owner, gymId, {
    code: `D${days}`,
    name: `${days} days`,
    durationValue: days,
    durationUnit: 'days',
    freezeDays: 5,
  });

/**
 * A register row with a phone, an adult account whose verified phone matches, the invite sent through the capturing test provider
 * and claimed: a real link, so the link events exist. Returns { user, memberId }.
 */
export async function linkedAdult(h, sql, staff, gymId, notices, name = 'Visit fixture') {
  const phone = nextPhone();
  const user = await adminPhoneAccount(h, notices, { phone });
  const memberId = randomUUID();
  ok(
    await h.rpc(
      'gym_command_v1',
      {
        p_command: {
          id: randomUUID(),
          gymId,
          ownerId: staff.id,
          kind: 'member.save',
          payload: {
            memberId,
            name,
            phone,
            ageStatus: 'adult',
            joinedOn: today(-60),
            noticeVersion: 'dev',
          },
        },
      },
      staff.token,
    ),
    'member.save',
  );
  const sent = await sendInvite(h, sql, staff, gymId, memberId);
  const out = ok(await claim(h, user, sent.code), 'claim');
  assert.equal(out.status, 'linked');
  return { user, memberId };
}

/**
 * Moves a member's link events back in time, so a visit with an older occurrence time still finds the member linked then. The link
 * events are append-only for every role, so the fixture lifts the guard inside ONE transaction on the disposable replay and puts it back.
 */
export function ageLink(sql, memberId, days = 30) {
  sql(
    `alter table private.gym_link_events disable trigger gym_link_events_append_only; update private.gym_link_events set created_at=created_at-interval '${days} days' where member_id='${memberId}'; alter table private.gym_link_events enable trigger gym_link_events_append_only`,
  );
}

/** A term for a member, starting `offset` days from today (negative: in the past) with the given plan. */
export async function term(h, owner, gymId, memberId, planId, startsOn) {
  const t = await issueTerm(h, owner, gymId, memberId, planId, startsOn);
  ok(t.out, 'membership.issue');
  return t.membershipId;
}

/** A catalog sweep: every column of every table in the public and private schemas, searched for a text. Returns the tables that hold it. */
export function tablesHolding(sql, needle) {
  const out = sql(
    `select string_agg(t.rel,',' order by t.rel) from (select c.oid::regclass::text rel from pg_class c where c.relkind='r' and c.relnamespace in ('public'::regnamespace,'private'::regnamespace)) t where (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s x where x::text like %L', t.rel, '%${needle}%'), false, true, '')))[1]::text::int > 0`,
  );
  return out === '' ? [] : out.split(',');
}

/** The container logs of the replay (database and API), searched for a text. Returns the container names whose logs hold it. */
export function logsHolding(projectId, needle) {
  const holding = [];
  for (const service of ['db', 'rest', 'kong', 'auth']) {
    const out = spawnSync('docker', ['logs', `supabase_${service}_${projectId}`], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
    assert.equal(out.status, 0, `docker logs of ${service} failed`);
    if (`${out.stdout}\n${out.stderr}`.includes(needle)) holding.push(service);
  }
  return holding;
}

/**
 * Holds the gym's advisory lock (the one every visit write takes, so concurrent events of one gym are handled one at a time) from a second
 * database session for a number of seconds. `ready` resolves once the lock is held; `done` resolves when the session ends and the lock is free.
 */
export function holdGymLock(options, gymId, seconds) {
  assert.match(gymId, /^[0-9a-f-]{36}$/);
  const db = localDatabase({
    projectDir: options.projectDir ?? REPO_ROOT,
    expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
  });
  const child = spawn(
    'docker',
    [
      'exec',
      '-i',
      db.container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `select pg_advisory_lock(hashtextextended('${gymId}',1))`,
      '-c',
      "select 'held'",
      '-c',
      `select pg_sleep(${Number(seconds)})`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let out = '';
  const ready = new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('held')) resolve();
    });
    child.on('error', reject);
    child.on('close', (code) =>
      reject(new Error(`the lock session ended (${code}) before it held the lock`)),
    );
  });
  const done = new Promise((resolve) => child.on('close', resolve));
  ready.catch(() => {});
  return { ready, done };
}

/** A refusal: the HTTP status and the hint the server put in the error body (the machine-readable reason). */
export const refusal = (out) => ({ status: out.status, hint: out.data?.hint ?? null });
