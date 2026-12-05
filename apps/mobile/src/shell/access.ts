import { requireBackend } from '@/lib/supabase';
import type { GymAccess } from './deep-link';
import type { ConsentPurpose } from './routes';

interface RoleRow {
  readonly gym_id: string;
  readonly role: string;
  readonly user_id: string;
  readonly revoked_at: string | null;
}
interface LinkRow {
  readonly id: string;
  readonly gym_id: string;
}
interface ConsentRow {
  readonly purpose: string;
  readonly decision: string;
  readonly recorded_at: string;
}

const PURPOSES: readonly ConsentPurpose[] = [
  'terms',
  'privacy',
  'ai_processing',
  'marketing',
  'location',
  'photos',
  'challenges',
];

/** gym id to role for this user's active roles, and gym id to the linked register row (first link wins). */
export function toGymAccess(
  userId: string,
  roles: readonly RoleRow[],
  links: readonly LinkRow[],
): GymAccess {
  const active = new Map<string, string>();
  for (const row of roles) {
    if (row.user_id === userId && row.revoked_at === null)
      active.set(row.gym_id.toLowerCase(), row.role);
  }
  const linked = new Map<string, string>();
  for (const row of links) {
    const gymId = row.gym_id.toLowerCase();
    if (!linked.has(gymId)) linked.set(gymId, row.id);
  }
  return { roles: active, linked };
}

/** Milliseconds for a timestamp; an unparseable one counts as the oldest possible instant. */
function instant(text: string): number {
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

/**
 * The purposes whose latest decision is `accepted`. Consent events are append-only, so the newest event for a
 * purpose wins: a later `withdrawn` or `declined` removes an earlier acceptance. Consent fails closed: on a
 * tie in time an acceptance never beats another decision, whatever the row order, and an event whose time
 * cannot be read is the oldest, so it cannot hide a newer withdrawal.
 */
export function acceptedPurposes(rows: readonly ConsentRow[]): ReadonlySet<ConsentPurpose> {
  const latest = new Map<ConsentPurpose, ConsentRow>();
  for (const row of rows) {
    const purpose = PURPOSES.find((p) => p === row.purpose);
    if (!purpose) continue;
    const seen = latest.get(purpose);
    const newer = !seen || instant(row.recorded_at) > instant(seen.recorded_at);
    const tie = seen && instant(row.recorded_at) === instant(seen.recorded_at);
    if (newer || (tie && row.decision !== 'accepted')) latest.set(purpose, row);
  }
  return new Set(
    [...latest].filter(([, row]) => row.decision === 'accepted').map(([purpose]) => purpose),
  );
}

/**
 * A failure that says the session or the role is gone, as opposed to a connection that dropped: an HTTP 401 or
 * 403, a PostgREST JWT error (`PGRST301` to `PGRST303`), or an insufficient-privilege error (`42501`).
 */
export function isAuthFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  if (status === 401 || status === 403 || code === '42501') return true;
  return typeof code === 'string' && /^PGRST30[1-3]$/.test(code);
}

/**
 * A PostgREST error carries a code but not the HTTP status, which sits on the response beside it. Keep both on
 * what is thrown, so `isAuthFailure` can see the status as well as the code.
 */
function failure(response: {
  readonly error: { readonly message: string; readonly code?: string };
  readonly status?: number;
}): Error {
  return Object.assign(new Error(response.error.message), {
    code: response.error.code,
    status: response.status,
  });
}

export async function loadGymAccess(userId: string): Promise<GymAccess> {
  const db = requireBackend();
  const [roles, links] = await Promise.all([
    db
      .from('gym_roles')
      .select('gym_id,role,user_id,revoked_at')
      .eq('user_id', userId)
      .is('revoked_at', null),
    db.from('gym_members').select('id,gym_id').eq('linked_user_id', userId),
  ]);
  if (roles.error) throw failure({ error: roles.error, status: roles.status });
  if (links.error) throw failure({ error: links.error, status: links.status });
  return toGymAccess(userId, roles.data, links.data);
}

export async function loadAcceptedConsent(): Promise<ReadonlySet<ConsentPurpose>> {
  const { data, error, status } = await requireBackend()
    .from('consent_events')
    .select('purpose,decision,recorded_at')
    .order('recorded_at', { ascending: false });
  if (error) throw failure({ error, status });
  return acceptedPurposes(data);
}
