import type { Operation } from '@fitlog/domain';
import { markStartup } from '@/lib/startup-trace';
import { createMemberStore, type MemberStore } from './member-store';
import { ownerBoundTransport } from './owner-guard';
import { usableProfile } from './profile-resolution';
import { isServerRefusal } from './session-outcome';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from './types';

export interface MemberSessionDeps {
  loadProfile(): Promise<Profile | null>;
  /** The signed-in account right now, asked again before queued work is sent. */
  currentUserId(): Promise<string | null>;
  load(): Promise<MemberData>;
  send(operation: Operation): Promise<unknown>;
  uuid(): string;
}
/** What the server said about a profile the workspace had already opened on. `same` includes "it could not be asked". */
export type ProfileAnswer =
  | { kind: 'same' }
  | { kind: 'changed'; profile: Profile }
  | { kind: 'missing' };
export type OpenedMember =
  | { kind: 'onboarding' }
  | {
      kind: 'ready';
      store: MemberStore;
      profile: Profile;
      /** Set when the workspace opened on the saved profile: asks the server behind it. Rejects with its refusal (D17). */
      confirm?: () => Promise<ProfileAnswer>;
    };

/**
 * Opens one account's workspace over its cache: the profile (the saved one first, G19.cold; the server's when nothing usable is
 * saved), the store, and the transport bound to this account (AC29). Returns null, with everything closed, when `isActive` turns
 * false (the account changed while this was opening).
 */
export async function openMemberStore(
  userId: string,
  cache: LocalCache,
  deps: MemberSessionDeps,
  isActive: () => boolean,
  { useSaved = true }: { readonly useSaved?: boolean } = {},
): Promise<OpenedMember | null> {
  try {
    // Sets a refusal parked come back only here, after the gate admitted this account again (the server said `home`), and are
    // in the outbox before the store reads it. An account that is still refused never reaches this call.
    await cache.restoreParked();
    const cached = await cache.read();
    const saved = useSaved ? usableProfile(userId, cached?.drafts.__profile) : undefined;
    const profile = saved ?? (await deps.loadProfile());
    markStartup(saved ? 'profile-from-phone' : 'profile-from-server');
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
    return {
      kind: 'ready',
      store,
      profile,
      ...(saved && { confirm: () => confirmProfile(store, saved, deps, isActive) }),
    };
  } catch (error) {
    await cache.close().catch(() => undefined);
    throw error;
  }
}

async function confirmProfile(
  store: MemberStore,
  opened: Profile,
  deps: Pick<MemberSessionDeps, 'loadProfile'>,
  isActive: () => boolean,
): Promise<ProfileAnswer> {
  let fresh: Profile | null;
  try {
    fresh = await deps.loadProfile();
  } catch (error) {
    if (isServerRefusal(error)) throw error;
    return { kind: 'same' };
  }
  // A workspace that is no longer the open one takes nothing from a late answer.
  if (!isActive()) return { kind: 'same' };
  if (!fresh) return { kind: 'missing' };
  if (fresh.id !== opened.id || isSame(fresh, opened)) return { kind: 'same' };
  const applied = await store.updateProfile(fresh, opened);
  return applied ? { kind: 'changed', profile: fresh } : { kind: 'same' };
}

const isSame = (a: Profile, b: Profile) =>
  (Object.keys(a) as (keyof Profile)[]).every((key) => a[key] === b[key]);

async function closed(cache: LocalCache): Promise<null> {
  await cache.close();
  return null;
}
