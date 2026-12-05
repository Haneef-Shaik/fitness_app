import { resolveTarget } from './identity-harness.mjs';
import { LOCAL_API_URL, REPO_ROOT } from './local-stack.mjs';

// Shared plumbing for the gym suites (verify-gym, verify-freezes, verify-gym-*). A suite takes the same two optional
// arguments as the MB-1 suites: a project directory and the API URL `supabase status --workdir <dir>` must report. With
// none, it runs against this repository's own shared local stack. A suite never talks to a target `supabase status` does
// not confirm, and the status output (it holds keys) is never printed.

/** `{ API_URL, SECRET_KEY, PUBLISHABLE_KEY }` for the checked target named by `argv` = [projectDir, expectedApiUrl]. */
export async function gymTarget(argv = process.argv.slice(2)) {
  const [projectDir = REPO_ROOT, expectedApiUrl = LOCAL_API_URL] = argv;
  const target = await resolveTarget({ projectDir, expectedApiUrl });
  return {
    API_URL: target.apiUrl,
    SECRET_KEY: target.secretKey,
    PUBLISHABLE_KEY: target.publishableKey,
  };
}

/** Gym tables with a `gym_id` column, children first: the order fixture cleanup deletes them in. */
export const GYM_CHILD_TABLES = [
  'gym_audit',
  'gym_commands',
  'gym_import_batches',
  'gym_correction_groups',
  'gym_requests',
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
  'gym_staff_invites',
  'gym_roles',
  'gym_receipt_counters',
];

const TWO_YEARS_MS = 2 * 366 * 86_400_000;

/**
 * Removes one disposable gym. Audit rows are append-only and leave only after the gym has been closed for the
 * retention period (one year), so the fixture is closed two years ago first. `call(path, { method, body, admin })` is the
 * suite's own request function. Returns the names of anything it could not remove.
 */
export async function purgeGym(call, gid) {
  const problems = [];
  const current = await call(`/rest/v1/gyms?id=eq.${gid}&select=closed_at`, { admin: true });
  const closedAt = current.data?.[0]?.closed_at;
  if (!closedAt || Date.parse(closedAt) > Date.now() - TWO_YEARS_MS) {
    const closed = await call(`/rest/v1/gyms?id=eq.${gid}`, {
      method: 'PATCH',
      admin: true,
      body: { closed_at: new Date(Date.now() - TWO_YEARS_MS).toISOString() },
    });
    if (!closed.ok) problems.push('gyms (close)');
  }
  for (const table of GYM_CHILD_TABLES) {
    const result = await call(`/rest/v1/${table}?gym_id=eq.${gid}`, {
      method: 'DELETE',
      admin: true,
    });
    if (!result.ok && !(table === 'gym_staff_invites' && result.status === 404))
      problems.push(table);
  }
  const gym = await call(`/rest/v1/gyms?id=eq.${gid}`, { method: 'DELETE', admin: true });
  if (!gym.ok) problems.push('gyms');
  return problems;
}
