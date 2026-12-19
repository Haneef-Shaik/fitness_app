import type { Operation } from '@fitlog/domain';
import { openMemberStore } from '@/data/member-session';
import {
  diskCache,
  exercise,
  fakeServer,
  profile,
  setInput,
  world,
  type Disk,
} from '@/data/__tests__/outbox-world';
import { deviceAdmits, firstRun, forgetAccount } from '../session-actions';

/**
 * D17 follow-up (QA-3, tracker OD19-D17): when the server refuses a session, the sets logged on the phone and not yet synced
 * are never wiped. They are parked in the account's encrypted store, hidden from every screen, never sent while the account is
 * refused and never seen or sent under another account; the same account admitted again gets them back in its outbox, and
 * they reach the server once; an account the server confirms erased loses them then (AC30).
 */
const OWNER = profile.id;
const OTHER = '00000000-0000-4000-8000-0000000000fe';

const mockDisks = new Map<string, Disk>();
const mockDevice = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('@/lib/supabase', () => ({ supabase: null, requireBackend: () => ({}) }));
jest.mock('@/data/cache', () => ({
  openCache: async (ownerId: string) => {
    const { diskCache: make } = jest.requireActual('@/data/__tests__/outbox-world');
    const disk = mockDisks.get(ownerId);
    if (!disk) throw new Error('no disk for the account');
    return make(disk);
  },
}));
jest.mock('../device-store', () => ({
  deviceStore: {
    getItem: async (key: string) => mockDevice.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockDevice.set(key, value),
    removeItem: async (key: string) => void mockDevice.delete(key),
  },
}));

const offline = {
  load: async () => {
    throw Object.assign(new Error('Network request failed'), { status: 0 });
  },
  send: async () => {
    throw Object.assign(new Error('Network request failed'), { status: 0 });
  },
};

/** Two sets logged with no network, the phone killed: what a refusal finds on the disk. */
async function loggedOffline(account = OWNER) {
  const w = world();
  mockDisks.set(account, w.disk);
  const store = w.open(offline, { ...profile, id: account });
  const { sessionId, instanceId } = await w.started(store);
  await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
  await store.logSet(sessionId, setInput(instanceId, { loadKg: 82.5 }), 90, w.uuid());
  await store.close();
  return { w, sessionId, instanceId, ids: w.disk.saved?.operations.map((o) => o.id) ?? [] };
}

const unsent = (disk: Disk): Operation[] => disk.saved?.operations ?? [];
const parked = (disk: Disk): Operation[] => disk.parked ?? [];
const kinds = (ops: Operation[]) => ops.map((o) => o.kind);

/** The workspace of `account` opened over its disk, signed in and online to `server`. */
function openWorkspace(account: string, disk: Disk, server = fakeServer()) {
  let n = 9000;
  return {
    server,
    opened: openMemberStore(
      account,
      diskCache(disk),
      {
        loadProfile: async () => ({ ...profile, id: account }),
        currentUserId: async () => account,
        load: server.load,
        send: server.send,
        uuid: () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`,
        profileTimeoutMs: 20,
      },
      () => true,
    ),
  };
}

beforeEach(() => {
  mockDisks.clear();
  mockDevice.clear();
});

describe('the server refuses the session while sets are unsynced (D17)', () => {
  it('parks the unsent operations and clears the rest: nothing is read back, nothing is sent', async () => {
    const { w } = await loggedOffline();
    expect(kinds(unsent(w.disk))).toEqual([
      'session.create',
      'session.update',
      'set.commit',
      'set.commit',
    ]);
    await forgetAccount(OWNER);
    expect(w.disk.saved).toBeNull();
    expect(kinds(parked(w.disk))).toEqual([
      'session.create',
      'session.update',
      'set.commit',
      'set.commit',
    ]);
    expect(w.server.send).not.toHaveBeenCalled();
    expect(await deviceAdmits(OWNER)).toBe(false);
  });

  it('the parked sets are not wiped by a second refusal of the same account', async () => {
    const { w } = await loggedOffline();
    await forgetAccount(OWNER);
    await forgetAccount(OWNER);
    expect(parked(w.disk)).toHaveLength(4);
  });

  it('a relaunch finds the account refused: nothing opens from the disk and the parked sets stay', async () => {
    const { w } = await loggedOffline();
    await forgetAccount(OWNER);
    // A new launch reads the same disk: the marker says refused, the cache shows nothing.
    await expect(deviceAdmits(OWNER)).resolves.toBe(false);
    await expect(diskCache(w.disk).read()).resolves.toBeNull();
    expect(parked(w.disk)).toHaveLength(4);
  });

  it('the same account admitted again gets the sets back in its outbox, and they reach the server exactly once', async () => {
    const { w, ids } = await loggedOffline();
    await forgetAccount(OWNER);
    await firstRun.markAdmitted(OWNER);
    const { opened, server } = openWorkspace(OWNER, w.disk);
    const ready = await opened;
    if (ready?.kind !== 'ready') throw new Error('not ready');
    expect(ready.store.getSnapshot().operations.map((o) => o.id)).toEqual(ids);
    await ready.store.sync();
    expect(server.applied).toEqual(ids);
    await ready.store.close();
    // The next launch finds nothing left to send, and nothing parked.
    expect(parked(w.disk)).toEqual([]);
    const again = openWorkspace(OWNER, w.disk, server);
    const second = await again.opened;
    if (second?.kind !== 'ready') throw new Error('not ready');
    await second.store.sync();
    expect(server.applied).toEqual(ids);
    expect(second.store.getSnapshot().data.sessions[0]?.sets).toHaveLength(2);
    await second.store.close();
  });

  it("another account signing in on this phone never sees or sends the first account's parked sets", async () => {
    const { w } = await loggedOffline();
    await forgetAccount(OWNER);
    const second = await loggedOffline(OTHER).catch(() => null);
    expect(second).not.toBeNull();
    // The other account's own disk is untouched by the first account's refusal.
    const otherDisk = mockDisks.get(OTHER);
    if (!otherDisk) throw new Error('no disk');
    const { opened, server } = openWorkspace(OTHER, otherDisk);
    const ready = await opened;
    if (ready?.kind !== 'ready') throw new Error('not ready');
    await ready.store.sync();
    expect(server.sent.every((o) => o.ownerId === OTHER)).toBe(true);
    expect(server.applied.length).toBe(4);
    await ready.store.close();
    expect(parked(w.disk)).toHaveLength(4);
  });

  it('a different account signing in with the first still refused is not given its sets, even on the same file name', async () => {
    const { w } = await loggedOffline();
    await forgetAccount(OWNER);
    const fresh = world();
    mockDisks.set(OTHER, fresh.disk);
    const { opened, server } = openWorkspace(OTHER, fresh.disk);
    const ready = await opened;
    if (ready?.kind !== 'ready') throw new Error('not ready');
    expect(ready.store.getSnapshot().operations).toEqual([]);
    await ready.store.sync();
    expect(server.send).not.toHaveBeenCalled();
    await ready.store.close();
    expect(parked(w.disk)).toHaveLength(4);
  });

  it('an account the server confirms erased loses its parked sets then (AC30)', async () => {
    const { w } = await loggedOffline();
    await forgetAccount(OWNER);
    expect(parked(w.disk)).toHaveLength(4);
    await forgetAccount(OWNER, { erased: true });
    expect(parked(w.disk)).toEqual([]);
    expect(w.disk.saved).toBeNull();
    await firstRun.markAdmitted(OWNER);
    const { opened, server } = openWorkspace(OWNER, w.disk);
    const ready = await opened;
    if (ready?.kind !== 'ready') throw new Error('not ready');
    expect(ready.store.getSnapshot().operations).toEqual([]);
    await ready.store.sync();
    expect(server.send).not.toHaveBeenCalled();
    await ready.store.close();
  });

  it('an erased account is wiped in one step: the sets are never parked on the way', async () => {
    const { w } = await loggedOffline();
    await forgetAccount(OWNER, { erased: true });
    expect(diskCache(w.disk).park).toBeDefined();
    expect(parked(w.disk)).toEqual([]);
    expect(w.disk.saved).toBeNull();
  });

  it('a refusal while nothing is unsent parks nothing and still clears the cache', async () => {
    const w = world();
    mockDisks.set(OWNER, w.disk);
    const store = w.open(offline);
    await w.started(store).catch(() => undefined);
    await store.close();
    w.disk.saved = { data: w.disk.saved!.data, operations: [], drafts: { __profile: profile } };
    await forgetAccount(OWNER);
    expect(w.disk.saved).toBeNull();
    expect(parked(w.disk)).toEqual([]);
  });

  it('keeps the unsent sets even when the refusal could not be written down first', async () => {
    const { w } = await loggedOffline();
    const failing = jest.spyOn(firstRun, 'markRefused').mockRejectedValue(new Error('keychain'));
    try {
      await expect(forgetAccount(OWNER)).rejects.toThrow('keychain');
    } finally {
      failing.mockRestore();
    }
    expect(parked(w.disk)).toHaveLength(4);
    expect(w.disk.saved).toBeNull();
  });
});

void exercise;
