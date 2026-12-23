import { openMemberStore, type MemberSessionDeps } from '../member-session';
import { emptyMemberData, type Profile } from '../types';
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
      saved: { data: emptyMemberData(), operations: [], drafts: { __profile: profile } },
      writes: 0,
    };
    const s = setup({ loadProfile: () => never<Profile | null>() }, disk);
    const opened = await s.open();
    expect(opened?.kind).toBe('ready');
  });

  it('does not use the saved profile of another account when the backend is down', async () => {
    const disk: Disk = {
      saved: {
        data: emptyMemberData(),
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

describe('the saved profile opens the workspace before the server is asked (G19.cold)', () => {
  const saved = (value: unknown): Disk => ({
    saved: { data: emptyMemberData(), operations: [], drafts: { __profile: value } },
    writes: 0,
  });
  const fresh: Profile = { ...profile, displayName: 'Fresh', locale: 'hi' };
  async function opened(patch: Partial<MemberSessionDeps>, disk = saved(profile)) {
    const s = setup(patch, disk);
    const result = await s.open();
    if (result?.kind !== 'ready') throw new Error('not ready');
    return { ...s, result };
  }

  it('does not wait for, or ask, the server to open', async () => {
    const loadProfile = jest.fn(() => never<Profile | null>());
    const { result } = await opened({ loadProfile });
    expect(result.profile).toEqual(profile);
    expect(loadProfile).not.toHaveBeenCalled();
    expect(result.confirm).toBeDefined();
  });

  it('confirm applies the server’s profile to the open store and saves it', async () => {
    const s = await opened({ loadProfile: async () => fresh });
    await expect(s.result.confirm!()).resolves.toEqual({ kind: 'changed', profile: fresh });
    expect(s.result.store.profile).toEqual(fresh);
    expect(s.disk.saved?.drafts.__profile).toEqual(fresh);
  });

  it('confirm changes nothing when the server’s profile is the same', async () => {
    const s = await opened({ loadProfile: async () => ({ ...profile }) });
    await expect(s.result.confirm!()).resolves.toEqual({ kind: 'same' });
  });

  it('confirm does not overwrite a change made on this phone while it was in flight', async () => {
    let answer!: (value: Profile) => void;
    const s = await opened({ loadProfile: () => new Promise((resolve) => (answer = resolve)) });
    const confirming = s.result.confirm!();
    await s.result.store.updateProfile({ ...profile, displayName: 'Mine' });
    answer(fresh);
    await expect(confirming).resolves.toEqual({ kind: 'same' });
    expect(s.result.store.profile.displayName).toBe('Mine');
  });

  it('confirm hands on a refusal, so the account is refused (D17)', async () => {
    const refusal = Object.assign(new Error('banned'), { status: 403, code: '42501' });
    const s = await opened({
      loadProfile: async () => {
        throw refusal;
      },
    });
    await expect(s.result.confirm!()).rejects.toBe(refusal);
  });

  it('confirm leaves the saved profile when the server cannot be reached', async () => {
    const s = await opened({
      loadProfile: async () => {
        throw new Error('Network request failed');
      },
    });
    await expect(s.result.confirm!()).resolves.toEqual({ kind: 'same' });
    expect(s.result.store.profile).toEqual(profile);
  });

  it('confirm applies nothing once the workspace is no longer the open one', async () => {
    let active = true;
    const disk = saved(profile);
    const s = setup({ loadProfile: async () => fresh }, disk);
    const result = await s.open(() => active);
    if (result?.kind !== 'ready') throw new Error('not ready');
    active = false;
    await expect(result.confirm!()).resolves.toEqual({ kind: 'same' });
    expect(result.store.profile).toEqual(profile);
  });

  it('confirm says the profile is missing when the server has none for this account', async () => {
    const s = await opened({ loadProfile: async () => null });
    await expect(s.result.confirm!()).resolves.toEqual({ kind: 'missing' });
  });

  it('asks the server, not the phone, when told not to open on the saved profile', async () => {
    const disk = saved(profile);
    const s = setup({ loadProfile: async () => null }, disk);
    await expect(
      openMemberStore(profile.id, s.cache, s.deps, () => true, { useSaved: false }),
    ).resolves.toEqual({ kind: 'onboarding' });
  });

  it.each([
    ['another account’s', { ...profile, id: other }],
    ['one of an unreadable shape', { id: profile.id, displayName: 'Old' }],
  ])('never opens on %s saved profile: the server is asked', async (_name, value) => {
    const loadProfile = jest.fn(async () => profile);
    const s = await opened({ loadProfile }, saved(value));
    expect(loadProfile).toHaveBeenCalled();
    expect(s.result.profile).toEqual(profile);
    expect(s.result.confirm).toBeUndefined();
  });
});
