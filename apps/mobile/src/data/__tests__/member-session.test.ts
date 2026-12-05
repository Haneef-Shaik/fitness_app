import { openMemberStore, type MemberSessionDeps } from '../member-session';
import type { Profile } from '../types';
import { counter, diskCache, fakeServer, profile, type Disk } from './outbox-world';

/**
 * The wiring MemberProvider relies on (MB-3 box 2): the workspace of an account is bound to that account, opens from the
 * cache without waiting for the network, and never writes another account's profile into this account's cache.
 */
const other = '00000000-0000-4000-8000-0000000000ff';
const never = <T>() => new Promise<T>(() => {});

function setup(patch: Partial<MemberSessionDeps> = {}, disk: Disk = { saved: null, writes: 0 }) {
  const server = fakeServer();
  let signedIn: string | null = profile.id;
  const cache = diskCache(disk);
  const deps: MemberSessionDeps = {
    loadProfile: async () => profile,
    currentUserId: async () => signedIn,
    load: server.load,
    send: server.send,
    uuid: counter(),
    profileTimeoutMs: 20,
    ...patch,
  };
  return {
    disk,
    cache,
    server,
    deps,
    signIn: (id: string | null) => {
      signedIn = id;
    },
    open: (active: () => boolean = () => true) => openMemberStore(profile.id, cache, deps, active),
  };
}

describe('opening one account’s workspace', () => {
  it('opens a ready store for the signed-in account and saves its profile in its cache', async () => {
    const s = setup();
    const opened = await s.open();
    expect(opened?.kind).toBe('ready');
    expect(s.disk.saved?.drafts.__profile).toEqual(profile);
  });

  it('queued work is not sent once another account is signed in: the store is bound to its account', async () => {
    const s = setup();
    const opened = await s.open();
    if (opened?.kind !== 'ready') throw new Error('not ready');
    await opened.store.sync(); // the first sync, started at open, has finished
    await opened.store.startWorkout('Scratch');
    s.signIn(other);
    await opened.store.sync();
    expect(s.server.send).not.toHaveBeenCalled();
    expect(opened.store.getSnapshot().authPaused).toBe(true);
    expect(opened.store.getSnapshot().operations[0]?.attempts).toBe(0);
    s.signIn(profile.id);
    await opened.store.sync();
    expect(s.server.send).toHaveBeenCalled();
  });

  it('refuses a profile that belongs to another account, and writes nothing into this cache', async () => {
    const s = setup({ loadProfile: async () => ({ ...profile, id: other }) });
    await expect(s.open()).rejects.toThrow('Account changed');
    expect(s.disk.saved).toBeNull();
    expect(s.cache.close).toHaveBeenCalled();
  });

  it('asks for onboarding when the account has no profile yet', async () => {
    const s = setup({ loadProfile: async () => null });
    await expect(s.open()).resolves.toEqual({ kind: 'onboarding' });
    expect(s.disk.saved).toBeNull();
  });

  it('closes everything and returns nothing when the account changed while it was opening', async () => {
    const s = setup();
    await expect(s.open(() => false)).resolves.toBeNull();
    expect(s.cache.close).toHaveBeenCalled();
    expect(s.disk.saved).toBeNull();
  });

  it('and closes the store when the account changed after the store was built', async () => {
    const s = setup();
    let calls = 0;
    await expect(s.open(() => ++calls < 2)).resolves.toBeNull();
    expect(s.cache.close).toHaveBeenCalled();
  });

  it('opens from the saved profile when the backend never answers, after the wait', async () => {
    const disk: Disk = {
      saved: { data: { ...emptyData() }, operations: [], drafts: { __profile: profile } },
      writes: 0,
    };
    const s = setup({ loadProfile: () => never<Profile | null>() }, disk);
    const opened = await s.open();
    expect(opened?.kind).toBe('ready');
  });

  it('does not use the saved profile of another account when the backend is down', async () => {
    const disk: Disk = {
      saved: {
        data: { ...emptyData() },
        operations: [],
        drafts: { __profile: { ...profile, id: other } },
      },
      writes: 0,
    };
    const s = setup(
      {
        loadProfile: async () => {
          throw new Error('Network request failed');
        },
      },
      disk,
    );
    await expect(s.open()).rejects.toThrow('Network request failed');
  });

  it('opens without waiting for a sync that never finishes, so logging is never held behind the network', async () => {
    const s = setup({ load: () => never() });
    const opened = await s.open();
    expect(opened?.kind).toBe('ready');
    if (opened?.kind !== 'ready') return;
    const id = await opened.store.startWorkout('Scratch');
    expect(opened.store.getSnapshot().data.sessions.map((x) => x.id)).toContain(id);
  });
});

function emptyData() {
  return {
    exercises: [],
    programmes: [],
    sessions: [],
    foods: [],
    meals: [],
    targets: [],
    body: [],
    goals: [],
    occurrences: [],
  };
}
