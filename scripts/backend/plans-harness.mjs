import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief, runSuite } from './identity-harness.mjs';

// Shared plumbing for MB-2's suites (verify-plans, verify-schedule, verify-snapshots). Every account is synthetic and
// removed afterwards. Sessions and occurrences reference each other, so cleanup first clears one side of that loop with the
// service role, then lets the generic harness cleanup remove the rest.

export const GLOBAL_BENCH = '20000000-0000-4000-8000-000000000001';
export const GLOBAL_SQUAT = '20000000-0000-4000-8000-000000000002';
export const code = (result) => result.data?.code ?? result.data?.error_code;
export const message = (result) => String(result.data?.message ?? '');

const dateFormat = (zone) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
/** The date `at` (now by default) has in `zone`. */
export const localDate = (zone, at = new Date()) => dateFormat(zone).format(at);
export const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A member account that has completed adult activation, plus a token. `ids` collects every account for cleanup. */
export async function activeMember(h, label, ids, { timezone = 'Asia/Kolkata' } = {}) {
  const account = await h.confirmedAccount(label);
  ids.push(account.id);
  const token = await h.token(account);
  const notices = await h.call(
    '/rest/v1/notice_versions?select=notice,version,published_at&order=published_at.desc,version.desc',
  );
  const terms = notices.data.find((row) => row.notice === 'terms').version;
  const privacy = notices.data.find((row) => row.notice === 'privacy').version;
  const done = await h.rpc(
    'complete_onboarding_v1',
    {
      p_name: `MB-2 ${label}`,
      p_dob: '1990-05-01',
      p_timezone: timezone,
      p_locale: 'en',
      p_terms: terms,
      p_privacy: privacy,
    },
    token,
  );
  assert.equal(done.ok, true, `Activating ${label} failed: ${brief(done)}`);
  return { ...account, token, timezone };
}

/** An apply_operation_v1 envelope for one member. */
export function operation(member, kind, entityId, baseRevision, payload, dependencies = []) {
  return {
    id: randomUUID(),
    ownerId: member.id,
    entityId,
    kind,
    baseRevision,
    payload,
    dependencies,
  };
}
export const apply = (h, member, op) =>
  h.rpc('apply_operation_v1', { p_operation: op }, member.token);
/** Applies and asserts success; returns the outcome. */
export async function applyOk(h, member, op) {
  const out = await apply(h, member, op);
  assert.equal(out.ok, true, `${op.kind} failed: ${brief(out)} ${message(out)}`);
  return out.data;
}
/** Applies and asserts a refusal with the given SQLSTATE; returns the response. */
export async function applyRefused(h, member, op, sqlstate, why = op.kind) {
  const out = await apply(h, member, op);
  assert.equal(out.ok, false, `${why} should be refused`);
  assert.equal(code(out), sqlstate, `${why}: ${brief(out)} ${message(out)}`);
  return out;
}

export const exerciseDraft = (id, overrides = {}) => ({
  id,
  name: 'MB-2 custom press',
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Dumbbell',
  primaryMuscles: ['Chest'],
  secondaryMuscles: ['Triceps'],
  instructions: 'Press the weights up with control.',
  aliases: ['mb2 press'],
  ...overrides,
});

export const prescriptionDraft = (id, exerciseId, exerciseVersion = 1, overrides = {}) => ({
  id,
  exerciseId,
  exerciseVersion,
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
  ...overrides,
});

/** Creates a programme with one day and the given prescriptions; returns ids and the programme's latest revision. */
export async function buildProgramme(
  h,
  member,
  { name = 'MB-2 programme', day = {}, prescriptions } = {},
) {
  const programmeId = randomUUID();
  const dayId = randomUUID();
  let revision = (
    await applyOk(
      h,
      member,
      operation(member, 'programme.create', programmeId, 0, {
        programme: { id: programmeId, name, description: '' },
      }),
    )
  ).revision;
  revision = (
    await applyOk(
      h,
      member,
      operation(member, 'day.save', programmeId, revision, {
        day: { id: dayId, name: 'Chest day', notes: '', weekdays: [], ...day },
      }),
    )
  ).revision;
  const list = prescriptions ?? [prescriptionDraft(randomUUID(), GLOBAL_BENCH)];
  const ids = [];
  for (const prescription of list) {
    revision = (
      await applyOk(
        h,
        member,
        operation(member, 'prescription.save', programmeId, revision, { dayId, prescription }),
      )
    ).revision;
    ids.push(prescription.id);
  }
  return { programmeId, dayId, revision, prescriptionIds: ids };
}

/** Rows of one table for one owner, read with the service role. */
export async function adminRows(h, table, query) {
  const out = await h.call(`/rest/v1/${table}?${query}`, { admin: true });
  assert.equal(out.ok, true, `reading ${table}: ${brief(out)}`);
  return out.data;
}

/**
 * Wraps the harness cleanup so sessions and occurrences, which reference each other, can both be removed, and so any gym
 * the suite created goes too. `ids` is the array activeMember filled; `gyms` the gym ids the suite made.
 */
export function withPlanCleanup(h, ids, gyms = []) {
  const generic = h.cleanup;
  h.cleanup = async () => {
    const problems = [];
    if (ids.length) {
      const filter = encodeURIComponent(`in.(${ids.join(',')})`);
      const detach = await h.call(`/rest/v1/workout_sessions?owner_id=${filter}`, {
        method: 'PATCH',
        admin: true,
        body: { occurrence_id: null },
      });
      if (!detach.ok) problems.push(`detach sessions (${brief(detach)})`);
      const drop = await h.call(`/rest/v1/schedule_occurrences?owner_id=${filter}`, {
        method: 'DELETE',
        admin: true,
      });
      if (!drop.ok) problems.push(`schedule_occurrences (${brief(drop)})`);
    }
    for (const gid of gyms) {
      for (const table of [
        'gym_audit',
        'gym_commands',
        'gym_receipts',
        'gym_allocations',
        'gym_principal_events',
        'gym_payments',
        'gym_charge_adjustments',
        'gym_charges',
        'gym_freezes',
        'gym_memberships',
        'gym_plans',
        'gym_visits',
        'gym_members',
        'gym_roles',
        'gym_receipt_counters',
      ]) {
        const out = await h.call(`/rest/v1/${table}?gym_id=eq.${gid}`, {
          method: 'DELETE',
          admin: true,
        });
        if (!out.ok) problems.push(`${table} (${brief(out)})`);
      }
      const gym = await h.call(`/rest/v1/gyms?id=eq.${gid}`, { method: 'DELETE', admin: true });
      if (!gym.ok) problems.push(`gyms (${brief(gym)})`);
    }
    return [...problems, ...(await generic())];
  };
}

/** runSuite with a plan-aware cleanup: the suite function gets `ids` and `gyms` to fill. */
export function runPlanSuite(name, suite, options) {
  return runSuite(
    name,
    async (context) => {
      const ids = [];
      const gyms = [];
      withPlanCleanup(context.h, ids, gyms);
      await suite({ ...context, ids, gyms });
    },
    options,
  );
}
