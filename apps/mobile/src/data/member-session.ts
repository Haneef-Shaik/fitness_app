import type { Operation } from '@fitlog/domain';
import { createMemberStore, type MemberStore } from './member-store';
import { ownerBoundTransport } from './owner-guard';
import { resolveProfile } from './profile-resolution';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from './types';

export interface MemberSessionDeps {
  loadProfile(): Promise<Profile | null>;
  /** The signed-in account right now, asked again before queued work is sent. */
  currentUserId(): Promise<string | null>;
  load(): Promise<MemberData>;
  send(operation: Operation): Promise<unknown>;
  uuid(): string;
  /** How long a saved profile waits for the backend before it opens the workspace (default 3 s). */
  profileTimeoutMs?: number;
}
export type OpenedMember =
  | { kind: 'onboarding' }
  | { kind: 'ready'; store: MemberStore; profile: Profile };

/**
 * Opens one account's workspace over its cache: the profile (the saved one when the backend cannot answer quickly), the
 * store, and the transport bound to this account (AC29). Returns null, with everything closed, when `isActive` turns false
 * (the account changed while this was opening).
 */
export async function openMemberStore(
  userId: string,
  cache: LocalCache,
  deps: MemberSessionDeps,
  isActive: () => boolean,
): Promise<OpenedMember | null> {
  try {
    // Sets a refusal parked come back only here, after the gate admitted this account again (the server said `home`), and are
    // in the outbox before the store reads it. An account that is still refused never reaches this call.
    await cache.restoreParked();
    const cached = await cache.read();
    const profile = await resolveProfile(
      userId,
      deps.loadProfile,
      cached?.drafts.__profile as Profile | undefined,
      deps.profileTimeoutMs,
    );
    if (!isActive()) return await closed(cache);
    if (!profile) {
      await cache.close();
      return { kind: 'onboarding' };
    }
    // The cache belongs to `userId`; a profile of anyone else must never be written into it.
    if (profile.id !== userId) throw new Error('Account changed');
    await cache.write(cached?.data ?? emptyMemberData(), cached?.operations ?? [], {
      ...cached?.drafts,
      __profile: profile,
    });
    const transport = ownerBoundTransport(profile.id, {
      userId: deps.currentUserId,
      load: deps.load,
      send: deps.send,
    });
    const store = createMemberStore(profile, cache, transport, deps.uuid);
    // The workspace opens from the cache; syncing is not waited for, so a network that hangs never holds logging back.
    await store.initialize({ awaitSync: false });
    if (!isActive()) {
      await store.close();
      return null;
    }
    return { kind: 'ready', store, profile };
  } catch (error) {
    await cache.close().catch(() => undefined);
    throw error;
  }
}

async function closed(cache: LocalCache): Promise<null> {
  await cache.close();
  return null;
}
