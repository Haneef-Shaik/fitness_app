import type { GymRegisterPage, GymRegisterQuery } from '@fitlog/domain';
import type { MemberStore } from '@/data/member-store';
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
 * 20.1.1: encrypted and account-isolated). Signing out or switching account clears that store, so the roster
 * goes with it; this module adds the 24-hour and 72-hour rules and the purge on a revoked role.
 */
const PAGE = 100;
const MAX_PAGES = 60;
const keyFor = (gymId: string) => `gym-roster:v1:${gymId.toLowerCase()}`;

export interface RosterWho {
  readonly userId: string;
  readonly gymId: string;
}
export interface RosterRead {
  readonly roster: RosterCache | null;
  readonly freshness: RosterFreshness;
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

/** loadRoster, then delete from storage whatever the rules say is past keeping. Run on every foreground. */
export async function sweepRoster(
  store: MemberStore,
  who: RosterWho,
  now: number,
): Promise<RosterRead> {
  const result = loadRoster(store, who, now);
  if (result.freshness === 'purge') await purgeRoster(store, who.gymId);
  return result;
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
    for (let pages = 0; pages < MAX_PAGES; pages += 1) {
      const result = await load(gymId, query);
      rows.push(...result.rows);
      if (result.nextCursor === null) break;
      query = { ...query, after: result.nextCursor };
    }
    const roster = buildRoster({ userId, gymId, role, rows, now: now() });
    await store.saveDraft(keyFor(gymId), roster);
    return roster;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && REVOKED.has(code)) await purgeRoster(store, gymId);
    throw error;
  }
}
