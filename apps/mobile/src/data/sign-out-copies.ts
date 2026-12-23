import { emptyMemberData, type MemberData } from './types';
import { openCache } from './cache';
import { COLLECTIONS, type Persisted } from './cache-rows';
import { CHECKIN_OUTBOX_KEY } from './gym-checkin-outbox';
import { GYM_OUTBOX_KEY } from './gym-outbox';
import { LAST_LOADED_KEY, isUnsynced } from './member-store-support';
import { afterStoreClosed, rewriteInTurn } from './store-closing';
import { ROSTER_PREFIX } from '@/features/gym/roster/roster-store';

// AP-6: what was downloaded to be read offline leaves the phone at sign-out and when another account takes the session
// (PRD 20.1.1 names the gym roster; the member's own records go the same way). What has not reached the server stays in the
// account's own encrypted file: a sign-out never loses unsent work, and the next sign-in downloads the rest again.
// The saved profile, gym links and gym cards are G19.cold's to remove.

/** The queued gym work the server has not taken yet; its confirmed entries are a copy of server records. */
const DONE_STATUS: Readonly<Record<string, string>> = {
  [GYM_OUTBOX_KEY]: 'confirmed',
  [CHECKIN_OUTBOX_KEY]: 'synced',
};

const isDownload = (key: string) => key === LAST_LOADED_KEY || key.startsWith(ROSTER_PREFIX);

function keptDraft(key: string, value: unknown): unknown {
  const done = DONE_STATUS[key];
  if (done === undefined || !Array.isArray(value)) return value;
  return value.filter((entry: { status?: unknown } | null) => entry?.status !== done);
}

export function keptAfterSignOut({ data, operations, drafts }: Persisted): Persisted {
  const unsent = operations.filter(isUnsynced);
  const waiting = new Set(unsent.map((operation) => operation.entityId));
  const kept = emptyMemberData() as unknown as Record<string, unknown>;
  for (const list of COLLECTIONS)
    kept[list] = ((data[list] ?? []) as { id: string }[]).filter((e) => waiting.has(e.id));
  return {
    data: kept as unknown as MemberData,
    operations: unsent,
    drafts: Object.fromEntries(
      Object.entries(drafts)
        .filter(([key]) => !isDownload(key))
        .map(([key, value]) => [key, keptDraft(key, value)]),
    ),
  };
}

/** `isBack` is asked once the old store has closed: an account signed in again meanwhile has a new store writing its own. */
export async function clearSyncedCopies(
  userId: string,
  isBack: () => boolean = () => false,
): Promise<void> {
  await afterStoreClosed(userId);
  await rewriteInTurn(userId, async () => {
    if (isBack()) return;
    const cache = await openCache(userId);
    try {
      const saved = await cache.read();
      if (!saved) return;
      const next = keptAfterSignOut(saved);
      await cache.write(next.data, next.operations, next.drafts);
    } finally {
      await cache.close().catch(() => undefined);
    }
  });
}
