import type { GymRegisterPage, GymRegisterQuery } from '@fitlog/domain';
import type { MemberStore } from '@/data/member-store';
import { GYM_OUTBOX_KEY } from '@/data/queued-work';
import type { StaffRole } from '@/shell/workspace';
import {
  buildRoster,
  rosterFreshness,
  toRosterEntry,
  type RosterCache,
  type RosterFreshness,
} from './roster-policy';

/**
 * The downloaded roster lives in the signed-in member's own encrypted store, under one key per gym (PRD
 * 20.1.1: encrypted and account-isolated). This module adds the 24-hour and 72-hour rules and the purge on a
 * revoked role. `sweepAllRosters` is what a shell-level caller runs on start and foreground (see the handoff for the
 * wiring that belongs to another lane); sign-out is a request to that lane, not done here.
 */
const PAGE = 100;
const MAX_PAGES = 60;
export const ROSTER_PREFIX = 'gym-roster:v1:';
const keyFor = (gymId: string) => `${ROSTER_PREFIX}${gymId.toLowerCase()}`;

/**
 * The gym whose member a form draft was filled from, or null for any other draft. The edit form of a member holds that
 * person's record; the form of a member not yet added was typed here and is nowhere else.
 */
export function memberEditGym(key: string): string | null {
  const match = /^gym:([^:]+):member:/.exec(key);
  return match && !key.endsWith(':member:new') ? match[1]!.toLowerCase() : null;
}

export interface RosterWho {
  readonly userId: string;
  readonly gymId: string;
}
export interface RosterRead {
  readonly roster: RosterCache | null;
  readonly freshness: RosterFreshness;
}

export class RosterTooLargeError extends Error {
  readonly code = 'ROSTER_TOO_LARGE';
  constructor() {
    super('The register is too large to keep whole on this phone');
  }
}

export class RosterStaleError extends Error {
  readonly code = 'ROSTER_STALE';
  constructor(readonly freshness: RosterFreshness | 'missing') {
    super('The roster is missing or older than 24 hours');
  }
}

function parseStored(value: unknown): RosterCache | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  try {
    if (
      typeof raw.userId !== 'string' ||
      typeof raw.gymId !== 'string' ||
      typeof raw.syncedAt !== 'string' ||
      !Array.isArray(raw.rows) ||
      (raw.role !== 'owner' && raw.role !== 'manager' && raw.role !== 'front_desk')
    ) {
      return null;
    }
    // Each stored row is read back through the allow-list too, so a row written by an older build cannot leak a field.
    return {
      userId: raw.userId,
      gymId: raw.gymId,
      role: raw.role,
      syncedAt: raw.syncedAt,
      rows: raw.rows.map(toRosterEntry),
    };
  } catch {
    return null;
  }
}

/** Reads the roster without changing anything. A purge-due or unreadable roster reads as none. */
export function loadRoster(store: MemberStore, who: RosterWho, now: number): RosterRead {
  const roster = parseStored(store.getSnapshot().drafts[keyFor(who.gymId)]);
  if (!roster) return { roster: null, freshness: 'purge' };
  const freshness = rosterFreshness(roster, now, who);
  return freshness === 'purge' ? { roster: null, freshness } : { roster, freshness };
}

/** Deletes the roster of a gym: the stored value is replaced by null, so no row remains. */
export async function purgeRoster(store: MemberStore, gymId: string): Promise<void> {
  if (store.getSnapshot().drafts[keyFor(gymId)] == null) return;
  await store.mutateDraft(keyFor(gymId), () => null);
}

/** loadRoster, then delete from storage whatever the rules say is past keeping. */
export async function sweepRoster(
  store: MemberStore,
  who: RosterWho,
  now: number,
): Promise<RosterRead> {
  const result = loadRoster(store, who, now);
  if (result.freshness === 'purge') await purgeRoster(store, who.gymId);
  return result;
}

const sentFor = (value: unknown, staff: ReadonlySet<string>): boolean => {
  const command = value as { status?: unknown; gymId?: unknown } | null;
  return command?.status === 'confirmed' && !staff.has(String(command.gymId).toLowerCase());
};

/**
 * What else the phone holds of a gym where the staff role is gone, as a session end takes it: the forms filled from its
 * members and the commands the server already has. Unsent commands stay, and so does what was typed here.
 */
async function dropLostGymCopies(store: MemberStore, staff: ReadonlySet<string>): Promise<void> {
  const lostForm = (key: string) => {
    const gymId = memberEditGym(key);
    return gymId !== null && !staff.has(gymId);
  };
  const { drafts } = store.getSnapshot();
  // Each write rewrites the file, so none is made when there is nothing to take.
  if (Object.keys(drafts).some(lostForm)) await store.dropDrafts(lostForm);
  const commands = drafts[GYM_OUTBOX_KEY];
  if (Array.isArray(commands) && commands.some((command) => sentFor(command, staff)))
    await store.mutateDraft(GYM_OUTBOX_KEY, (current) =>
      Array.isArray(current) ? current.filter((command) => !sentFor(command, staff)) : current,
    );
}

/**
 * Sweeps every roster in the account's store, whichever screen is open: a roster 72 hours old, one that belongs to
 * another account, and (when the account's staff gyms are known) one for a gym where it no longer holds a staff role,
 * with the other copies of that gym. `staffGyms` is left out while the roles are still loading, so nothing is purged on
 * a guess.
 */
export async function sweepAllRosters(
  store: MemberStore,
  input: {
    readonly userId: string;
    readonly now: number;
    readonly staffGyms?: ReadonlySet<string> | undefined;
  },
): Promise<void> {
  const staff = input.staffGyms
    ? new Set([...input.staffGyms].map((id) => id.toLowerCase()))
    : null;
  for (const [key, value] of Object.entries(store.getSnapshot().drafts)) {
    if (!key.startsWith(ROSTER_PREFIX) || value == null) continue;
    const gymId = key.slice(ROSTER_PREFIX.length);
    if (staff && !staff.has(gymId)) await purgeRoster(store, gymId);
    else await sweepRoster(store, { userId: input.userId, gymId }, input.now);
  }
  if (staff) await dropLostGymCopies(store, staff);
}

/** Throws unless a roster from the last 24 hours exists for this account and gym. */
export function assertRosterFresh(store: MemberStore, who: RosterWho, now: number): RosterCache {
  const { roster, freshness } = loadRoster(store, who, now);
  if (!roster) throw new RosterStaleError('missing');
  if (freshness !== 'fresh') throw new RosterStaleError(freshness);
  return roster;
}

type RosterLoader = (gymId: string, query: GymRegisterQuery) => Promise<GymRegisterPage>;
const REVOKED = new Set(['PT404', '42501']);
/** The answers that mean the staff role for a gym is gone (PRD 20.1.1 "detected revocation"). */
export const isRoleGone = (code: unknown): boolean => typeof code === 'string' && REVOKED.has(code);

/**
 * Downloads the register and replaces the roster. A read that fails leaves the earlier roster alone (its age
 * keeps counting), except when the server says the role is gone: that purges at once (PRD 20.1.1).
 */
export async function refreshRoster(input: {
  readonly store: MemberStore;
  readonly userId: string;
  readonly gymId: string;
  readonly role: StaffRole;
  readonly load: RosterLoader;
  readonly now?: () => number;
}): Promise<RosterCache> {
  const { store, userId, gymId, role, load } = input;
  const now = input.now ?? Date.now;
  try {
    const rows: unknown[] = [];
    let query: GymRegisterQuery = { archived: 'all', limit: PAGE };
    let more = true;
    for (let pages = 0; more && pages < MAX_PAGES; pages += 1) {
      const result = await load(gymId, query);
      rows.push(...result.rows);
      more = result.nextCursor !== null;
      if (result.nextCursor !== null) query = { ...query, after: result.nextCursor };
    }
    // A partial roster must never be kept as if it were the whole register.
    if (more) throw new RosterTooLargeError();
    const roster = buildRoster({ userId, gymId, role, rows, now: now() });
    await store.saveDraft(keyFor(gymId), roster);
    return roster;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (isRoleGone(code)) await purgeRoster(store, gymId);
    throw error;
  }
}
