import { z } from 'zod';
import { noteRemoval, removalMark, removedSince } from './copy-removals';
import type { MemberStore } from './member-store';

// G19.app, NF-04: the gym links a member was last told about, kept in their own encrypted store so that an offline cold start can
// still reach their card and Check in. It holds links only, never a role: nothing here can open a staff screen, and the server
// still decides every request. It is refused when it belongs to another account, is older than the maximum age or is not its shape.

export const LINKED_KEY = 'gym-linked:v1';
export const LINKED_MAX_AGE_MS = 7 * 24 * 3_600_000;
/** How far the phone's clock may sit before the save and the copy still be believed. */
const CLOCK_SLACK_MS = 5 * 60_000;

const stored = z
  .object({
    userId: z.uuid(),
    savedAt: z.iso.datetime(),
    linked: z.array(z.object({ gymId: z.string(), memberId: z.string() }).strict()),
  })
  .strict();

/** The copy, or null when it is absent, not its shape or another account's. */
function parse(store: MemberStore, raw: unknown): z.infer<typeof stored> | null {
  const parsed = stored.safeParse(raw);
  if (!parsed.success || parsed.data.userId !== store.profile.id) return null;
  return parsed.data;
}

/** The links kept on this phone (gym id to the caller's member id), or null when none may be used. */
export function loadLinkedGyms(
  store: MemberStore,
  now: () => number = Date.now,
): ReadonlyMap<string, string> | null {
  const value = parse(store, store.getSnapshot().drafts[LINKED_KEY]);
  if (!value || value.linked.length === 0) return null;
  const age = now() - Date.parse(value.savedAt);
  if (age > LINKED_MAX_AGE_MS || age < -CLOCK_SLACK_MS) return null;
  return new Map(value.linked.map((link) => [link.gymId, link.memberId]));
}

/** Always goes through the write queue, so a save that is still being written is removed too. */
export async function clearLinkedGyms(store: MemberStore): Promise<void> {
  noteRemoval(store.profile.id, 'links');
  await store.mutateDraft(LINKED_KEY, () => null);
}

/**
 * Replaces the copy with the links of a live answer. An answer with no links removes it. `since` is the removal mark taken when
 * the answer was asked for: a removal after that (a sign-out, a gym left) wins over what the answer says.
 */
export async function saveLinkedGyms(
  store: MemberStore,
  linked: ReadonlyMap<string, string>,
  now: () => number = Date.now,
  since: number = removalMark(),
): Promise<void> {
  const userId = store.profile.id;
  if (removedSince(since, userId, 'links')) return;
  if (linked.size === 0) return clearLinkedGyms(store);
  const next = stored.parse({
    userId: store.profile.id,
    savedAt: new Date(now()).toISOString(),
    linked: [...linked]
      .filter(([gymId]) => !removedSince(since, userId, gymId))
      .map(([gymId, memberId]) => ({ gymId, memberId })),
  });
  await store.saveDraft(LINKED_KEY, next);
}

/** Drops one gym from the copy (left it, or the server said the link is gone). The age of the rest is unchanged. */
export async function forgetLinkedGym(store: MemberStore, gymId: string): Promise<void> {
  const wanted = gymId.toLowerCase();
  noteRemoval(store.profile.id, gymId);
  // Read and written in one step of the write queue, so a save waiting in it is not undone.
  await store.mutateDraft(LINKED_KEY, (raw) => {
    const value = parse(store, raw);
    if (!value) return raw ?? null;
    const linked = value.linked.filter((link) => link.gymId.toLowerCase() !== wanted);
    return linked.length === 0 ? null : { ...value, linked };
  });
}
