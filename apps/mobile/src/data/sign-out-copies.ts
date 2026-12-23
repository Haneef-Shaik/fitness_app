import { emptyMemberData, type MemberData } from './types';
import { openCache } from './cache';
import { COLLECTIONS, type Persisted } from './cache-rows';
import { GYM_OUTBOX_KEY, QUEUE_KEYS, unsentEntries } from './queued-work';
import { LAST_LOADED_KEY, isUnsynced } from './member-store-support';
import { afterStoreClosed, rewriteInTurn } from './store-closing';
import { ROSTER_PREFIX, memberEditGym } from '@/features/gym/roster/roster-store';

// AP-6: what was downloaded to be read offline leaves the phone at sign-out and when another account takes the session
// (PRD 20.1.1 names the gym roster; the member's own records go the same way). What has not reached the server stays in the
// account's own encrypted file: a sign-out never loses unsent work, and the next sign-in downloads the rest again.
// The saved profile, gym links and gym cards are G19.cold's to remove.

const isDownload = (key: string) => key === LAST_LOADED_KEY || key.startsWith(ROSTER_PREFIX);

/** The edit form of a gym member, which holds that person's record; a member typed here and not yet added stays. */
const isMemberEdit = (key: string) => memberEditGym(key) !== null;

/**
 * Forms that are filled from a record, so their draft is a copy of it: the edit of a gym member, the targets, a picked exercise,
 * and the review of an AI meal analysis (the server's candidates, which it gives again; corrections not yet confirmed go with
 * it, as with any edit of a record, and a candidate is logged only once).
 */
const isFormCopy = (key: string) =>
  isMemberEdit(key) ||
  key.startsWith('ai-review:') ||
  key === 'nutrition-targets' ||
  key === 'exercise-detail';

/** What the phone holds of other people from the server: a downloaded roster and the edit forms of its members. */
const isGymCopy = (key: string) => key.startsWith(ROSTER_PREFIX) || isMemberEdit(key);

/** A gym queue keeps what the server has not taken; its sent entries are a copy of server records. */
const keptDraft = (key: string, value: unknown): unknown =>
  (QUEUE_KEYS as readonly string[]).includes(key) ? unsentEntries(key, value) : value;

export function keptAfterSignOut({ data, operations, drafts }: Persisted): Persisted {
  const unsent = operations.filter(isUnsynced);
  const waiting = new Set(unsent.map((operation) => operation.entityId));
  const kept = emptyMemberData() as unknown as Record<string, unknown>;
  const gone: string[] = [];
  for (const list of COLLECTIONS) {
    const held = (data[list] ?? []) as { id: string }[];
    kept[list] = held.filter((e) => waiting.has(e.id));
    gone.push(...held.filter((e) => !waiting.has(e.id)).map((e) => e.id));
  }
  // The edit form of a record names it in its key (`body-entry-<id>`, `food:<id>`), and goes with the record.
  const editsDropped = (key: string) => gone.some((id) => key.endsWith(id));
  return {
    data: kept as unknown as MemberData,
    operations: unsent,
    drafts: Object.fromEntries(
      Object.entries(drafts)
        .filter(([key]) => !isDownload(key) && !isFormCopy(key) && !editsDropped(key))
        .map(([key, value]) => [key, keptDraft(key, value)]),
    ),
  };
}

/** A session that ended on its own keeps the member's records (MB-1.offline); PRD 20.1.1 still takes other people's. */
function keptAfterSessionEnd({ data, operations, drafts }: Persisted): Persisted {
  return {
    data,
    operations,
    drafts: Object.fromEntries(
      Object.entries(drafts)
        .filter(([key]) => !isGymCopy(key))
        // A sent gym command is about another person; a sent check-in is the member's own and stays with their records.
        .map(([key, value]) => [key, key === GYM_OUTBOX_KEY ? keptDraft(key, value) : value]),
    ),
  };
}

/** `isBack` is asked once the old store has closed: an account signed in again meanwhile has a new store writing its own. */
async function reduceFile(
  userId: string,
  isBack: () => boolean,
  kept: (saved: Persisted) => Persisted,
): Promise<void> {
  await afterStoreClosed(userId);
  await rewriteInTurn(userId, async () => {
    if (isBack()) return;
    const cache = await openCache(userId);
    try {
      const saved = await cache.read();
      if (!saved) return;
      const next = kept(saved);
      await cache.write(next.data, next.operations, next.drafts);
    } finally {
      await cache.close().catch(() => undefined);
    }
  });
}

export const clearSyncedCopies = (userId: string, isBack: () => boolean = () => false) =>
  reduceFile(userId, isBack, keptAfterSignOut);

export const clearGymCopies = (userId: string, isBack: () => boolean = () => false) =>
  reduceFile(userId, isBack, keptAfterSessionEnd);
