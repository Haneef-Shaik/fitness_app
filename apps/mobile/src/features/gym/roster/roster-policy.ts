import { z } from 'zod';
import type { StaffRole } from '@/shell/workspace';

/**
 * The minimum operational offline roster (PRD 20.1.1). It is an allow-list: a column reaches the cache only
 * if it is named here, so a column the register read gains later is never cached by accident. Phone, email,
 * address, tags, administrative notes, the external ID, payment references and everything personal stay out.
 */
export const ROSTER_FIELDS = [
  'id',
  'number',
  'name',
  'ageStatus',
  'archived',
  'linkState',
  'revision',
  'status',
  'validThrough',
  'dueAmountPaise',
  'creditAmountPaise',
] as const;

const HOUR_MS = 3_600_000;
/** After this age the cache can still show names and numbers, but no staff mutation may be created from it. */
export const ROSTER_MUTATION_STOP_MS = 24 * HOUR_MS;
/** At this age the whole roster is deleted. */
export const ROSTER_PURGE_MS = 72 * HOUR_MS;

const entrySchema = z
  .object({
    id: z.uuid(),
    number: z.number().int().min(1),
    name: z.string(),
    ageStatus: z.enum(['adult', 'unknown']),
    archived: z.boolean(),
    linkState: z.enum(['linked', 'unlinked']),
    revision: z.number().int().min(1),
    status: z.enum(['active', 'frozen', 'scheduled', 'lapsed', 'cancelled', 'none']),
    validThrough: z.string().nullable(),
    dueAmountPaise: z.number().int().min(0),
    creditAmountPaise: z.number().int().min(0),
  })
  .strict();
export type RosterEntry = z.infer<typeof entrySchema>;

export interface RosterCache {
  readonly userId: string;
  readonly gymId: string;
  /** The staff role the last successful read was made under. It is a label only: a cached role is never authority. */
  readonly role: StaffRole;
  /** When the server last answered this account for this gym, as an ISO instant. The one clock both limits use. */
  readonly syncedAt: string;
  readonly rows: readonly RosterEntry[];
}

export type RosterFreshness = 'fresh' | 'stale' | 'purge';

/** Whether something the server sent at `readAt` may still be the ground for a new record: the same 24 hours as a saved list. */
export function isCurrentRead(readAt: number | null, now: number): boolean {
  return readAt !== null && now >= readAt && now - readAt <= ROSTER_MUTATION_STOP_MS;
}

/** Picks the allow-listed fields of a register row and checks them. Throws on a row that lacks one. */
export function toRosterEntry(row: unknown): RosterEntry {
  const source = (row ?? {}) as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const field of ROSTER_FIELDS) picked[field] = source[field];
  return entrySchema.parse(picked);
}

export function buildRoster(input: {
  readonly userId: string;
  readonly gymId: string;
  readonly role: StaffRole;
  readonly rows: readonly unknown[];
  readonly now: number;
}): RosterCache {
  return {
    userId: input.userId,
    gymId: input.gymId,
    role: input.role,
    syncedAt: new Date(input.now).toISOString(),
    rows: input.rows.map(toRosterEntry),
  };
}

/** Milliseconds since the last sync; NaN when the stored time cannot be read. */
export function rosterAge(roster: RosterCache, now: number): number {
  return now - Date.parse(roster.syncedAt);
}

/**
 * fresh: at most 24 hours old, so offline marking and payment may start from it.
 * stale: older (or the clock reads earlier than the sync): names only, no new mutation.
 * purge: 72 hours or more, an unreadable time, or another account or gym: delete it.
 */
export function rosterFreshness(
  roster: RosterCache,
  now: number,
  who: { readonly userId: string; readonly gymId: string },
): RosterFreshness {
  if (roster.userId !== who.userId || roster.gymId.toLowerCase() !== who.gymId.toLowerCase()) {
    return 'purge';
  }
  const age = rosterAge(roster, now);
  if (!Number.isFinite(age)) return 'purge';
  if (age >= ROSTER_PURGE_MS) return 'purge';
  if (age < 0 || age > ROSTER_MUTATION_STOP_MS) return 'stale';
  return 'fresh';
}
