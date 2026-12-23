import AsyncStorage from '@react-native-async-storage/async-storage';
import type { BodyEntry } from '@fitlog/domain';
import { loadHealthSettings, saveHealthSettings } from '../settings-store';
import { syncWeight, type SyncDeps } from '../sync';
import { fakeHealthStore, typed, OWNER } from './health-fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const NOW = Date.parse('2027-01-11T12:00:00.000Z');
const SINCE = '2026-12-12T12:00:00.000Z';
let ids = 0;

/** A server that keeps one entry per source and external id, as body.save does (20270111090000). */
function fakeServer(initial: BodyEntry[] = []) {
  let entries = initial;
  const importEntry = jest.fn(async (entry: BodyEntry) => {
    const seen = entries.some(
      (e) => e.source === entry.source && e.externalId === entry.externalId,
    );
    if (!seen) entries = [...entries, entry];
  });
  return { importEntry, entries: () => entries };
}

function deps(
  health: ReturnType<typeof fakeHealthStore>,
  server: ReturnType<typeof fakeServer>,
  over: Partial<SyncDeps> = {},
): SyncDeps {
  return {
    store: health,
    ownerId: OWNER,
    timezone: 'Asia/Kolkata',
    now: () => NOW,
    newId: () => `00000000-0000-4000-8000-${String(7000 + ids++).padStart(12, '0')}`,
    online: true,
    entries: () => server.entries(),
    commit: (work) => work(),
    importEntry: server.importEntry,
    signedInId: async () => OWNER,
    ...over,
  };
}
const turnOn = (over = {}) =>
  saveHealthSettings(OWNER, () => ({
    read: true,
    write: true,
    since: SINCE,
    exported: {},
    lastSyncAt: null,
    ...over,
  }));

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('syncWeight', () => {
  it('copies both ways once, and a second run does nothing: no loop', async () => {
    const health = fakeHealthStore({
      records: [{ externalId: 'hc-scale', weightKg: 70.2, marker: null }],
    });
    const server = fakeServer([typed(1)]);
    await turnOn();

    const first = await syncWeight(deps(health, server));
    expect(first).toMatchObject({ state: 'done', imported: 1, written: 1, removed: 0, failed: 0 });
    expect(health.records()).toHaveLength(2);

    const second = await syncWeight(deps(health, server));
    expect(second).toMatchObject({ state: 'done', imported: 0, written: 0, removed: 0 });
    expect(health.records()).toHaveLength(2);
    expect(server.entries()).toHaveLength(2);
    expect(health.write).toHaveBeenCalledTimes(1);
    expect(server.importEntry).toHaveBeenCalledTimes(1);
  });

  it('does not read its own copy back even on a phone that forgot what it wrote', async () => {
    const health = fakeHealthStore();
    const server = fakeServer([typed(1)]);
    await turnOn();
    await syncWeight(deps(health, server));
    await AsyncStorage.clear();
    await turnOn();
    await syncWeight(deps(health, server));
    expect(server.entries()).toHaveLength(1);
    expect(server.importEntry).not.toHaveBeenCalled();
  });

  it('does nothing at all while both choices are off', async () => {
    const health = fakeHealthStore();
    const server = fakeServer([typed(1)]);
    expect(await syncWeight(deps(health, server))).toMatchObject({ state: 'off' });
    expect(health.availability).not.toHaveBeenCalled();
    expect(health.read).not.toHaveBeenCalled();
    expect(health.write).not.toHaveBeenCalled();
  });

  it('only reads when only reading was chosen, and only writes when only writing was', async () => {
    const health = fakeHealthStore({ records: [{ externalId: 'a', weightKg: 70, marker: null }] });
    const server = fakeServer([typed(1)]);
    await turnOn({ write: false });
    await syncWeight(deps(health, server));
    expect(health.write).not.toHaveBeenCalled();
    expect(server.entries()).toHaveLength(2);

    await turnOn({ read: false });
    health.read.mockClear();
    await syncWeight(deps(health, server));
    expect(health.read).not.toHaveBeenCalled();
    expect(health.write).toHaveBeenCalledTimes(1);
  });

  it('stops when access is removed, and leaves every entry as it was', async () => {
    const health = fakeHealthStore({ records: [{ externalId: 'a', weightKg: 70, marker: null }] });
    const server = fakeServer([typed(1)]);
    await turnOn();
    await syncWeight(deps(health, server));
    const before = server.entries();
    health.revoke({ read: false, write: false });
    health.add({ externalId: 'later', weightKg: 69, marker: null });
    health.read.mockClear();
    health.write.mockClear();
    health.remove.mockClear();
    server.importEntry.mockClear();
    // Work is pending both ways: a weight to copy out, and a copy to take back.
    const pending = [
      ...before.filter((e) => e.id !== typed(1).id),
      { ...typed(1), deletedAt: '2027-01-11T11:00:00.000Z', revision: 2 },
      typed(2, { measuredAt: '2027-01-11T02:00:00.000Z' }),
    ];

    const out = await syncWeight(deps(health, server, { entries: () => pending }));

    expect(out).toMatchObject({ state: 'paused', revoked: { read: true, write: true } });
    expect(health.read).not.toHaveBeenCalled();
    expect(health.write).not.toHaveBeenCalled();
    expect(health.remove).not.toHaveBeenCalled();
    expect(server.importEntry).not.toHaveBeenCalled();
    expect(server.entries()).toEqual(before);
    // The choice is kept, so allowing access again resumes.
    expect(await loadHealthSettings(OWNER)).toMatchObject({ read: true, write: true });
  });

  it('keeps the other direction going when one is removed', async () => {
    const health = fakeHealthStore({ records: [{ externalId: 'a', weightKg: 70, marker: null }] });
    const server = fakeServer([typed(1)]);
    await turnOn();
    health.revoke({ read: false, write: true });
    const out = await syncWeight(deps(health, server));
    expect(out).toMatchObject({ state: 'done', revoked: { read: true, write: false }, written: 1 });
    expect(health.read).not.toHaveBeenCalled();
  });

  it('removes the copy of a weight deleted in FitLog', async () => {
    const health = fakeHealthStore();
    const server = fakeServer([typed(1)]);
    await turnOn();
    await syncWeight(deps(health, server));
    const deleted = { ...typed(1), deletedAt: '2027-01-11T11:00:00.000Z', revision: 2 };
    const out = await syncWeight(deps(health, fakeServer([deleted])));
    expect(out).toMatchObject({ state: 'done', removed: 1 });
    expect(health.records()).toEqual([]);
    expect((await loadHealthSettings(OWNER)).exported).toEqual({});
  });

  it('keeps going when one weight is refused, and counts it', async () => {
    const health = fakeHealthStore({
      records: [
        { externalId: 'a', weightKg: 70, marker: null },
        { externalId: 'b', weightKg: 71, marker: null },
      ],
    });
    const server = fakeServer();
    server.importEntry.mockImplementationOnce(async () => {
      throw new Error('refused');
    });
    await turnOn({ write: false });
    const out = await syncWeight(deps(health, server));
    expect(out).toMatchObject({ state: 'done', imported: 1, failed: 1 });
  });

  it('still writes, and says reading waits, without a connection', async () => {
    const health = fakeHealthStore({ records: [{ externalId: 'a', weightKg: 70, marker: null }] });
    const server = fakeServer([typed(1)]);
    await turnOn();
    const out = await syncWeight(deps(health, server, { online: false }));
    expect(out).toMatchObject({ state: 'done', offline: true, written: 1, imported: 0 });
    expect(server.importEntry).not.toHaveBeenCalled();
  });

  it('reports an error without recording a write that failed, and tries it again', async () => {
    const health = fakeHealthStore();
    const server = fakeServer([typed(1)]);
    await turnOn();
    health.write.mockRejectedValueOnce(new Error('provider died'));
    expect(await syncWeight(deps(health, server))).toMatchObject({ state: 'error' });
    expect((await loadHealthSettings(OWNER)).exported).toEqual({});
    expect(await syncWeight(deps(health, server))).toMatchObject({ state: 'done', written: 1 });
  });

  it('says when the health store is missing or needs an update', async () => {
    await turnOn();
    for (const availability of ['unavailable', 'update_needed'] as const) {
      const health = fakeHealthStore({ availability });
      expect(await syncWeight(deps(health, fakeServer()))).toMatchObject({ state: availability });
      expect(health.read).not.toHaveBeenCalled();
    }
  });

  it('records when it last synced', async () => {
    await turnOn();
    await syncWeight(deps(fakeHealthStore(), fakeServer()));
    expect((await loadHealthSettings(OWNER)).lastSyncAt).toBe(new Date(NOW).toISOString());
  });

  it('runs one sync at a time, so two cannot write the same weight', async () => {
    const health = fakeHealthStore();
    const server = fakeServer([typed(1)]);
    await turnOn();
    await Promise.all([syncWeight(deps(health, server)), syncWeight(deps(health, server))]);
    expect(health.write).toHaveBeenCalledTimes(1);
  });

  const two = () =>
    fakeHealthStore({
      records: [
        { externalId: 'a', weightKg: 70, marker: null },
        { externalId: 'b', weightKg: 71, marker: null },
      ],
    });

  it('Stop pressed during a sync ends it: no further imports and no write', async () => {
    const health = two();
    const server = fakeServer([typed(1)]);
    await turnOn();
    server.importEntry.mockImplementationOnce(async () => {
      await saveHealthSettings(OWNER, (current) => ({ ...current, read: false, write: false }));
    });
    const out = await syncWeight(deps(health, server));
    expect(server.importEntry).toHaveBeenCalledTimes(1);
    expect(health.write).not.toHaveBeenCalled();
    expect(out).toMatchObject({ state: 'done', imported: 1, written: 0 });
  });

  it.each([
    ['signed out', null],
    ['switched account', '00000000-0000-4000-8000-0000000000ff'],
  ])('does nothing more once the member has %s', async (_name, after) => {
    const health = two();
    const server = fakeServer([typed(1)]);
    await turnOn();
    let holder: string | null = OWNER;
    server.importEntry.mockImplementationOnce(async () => {
      holder = after;
    });
    await syncWeight(deps(health, server, { signedInId: async () => holder }));
    expect(server.importEntry).toHaveBeenCalledTimes(1);
    expect(health.write).not.toHaveBeenCalled();
  });

  // An expired session that cannot be renewed without a network is still this member's: sign-out needs no network.
  it('writes without a connection though the session cannot be checked', async () => {
    const health = fakeHealthStore();
    await turnOn();
    const out = await syncWeight(
      deps(health, fakeServer([typed(1)]), {
        online: false,
        signedInId: async () => {
          throw new Error('Network request failed');
        },
      }),
    );
    expect(out).toMatchObject({ state: 'done', written: 1 });
    expect(health.records()).toHaveLength(1);
  });

  it('does not wait long for a session check that never answers', async () => {
    const health = fakeHealthStore();
    await turnOn();
    jest.useFakeTimers();
    try {
      let out: unknown;
      void syncWeight(
        deps(health, fakeServer([typed(1)]), { signedInId: () => new Promise<never>(() => {}) }),
      ).then((result) => {
        out = result;
      });
      await jest.advanceTimersByTimeAsync(5000);
      expect(out).toMatchObject({ state: 'done', written: 1 });
    } finally {
      jest.useRealTimers();
    }
  });

  it('remembers a skipped copy, so correcting the entry does not bring it back', async () => {
    const health = fakeHealthStore({ records: [{ externalId: 'a', weightKg: 70, marker: null }] });
    const original = typed(1, { measuredAt: '2026-12-20T02:00:00.000Z', weightKg: 70 });
    await turnOn({ write: false });
    await syncWeight(deps(health, fakeServer([original])));
    expect((await loadHealthSettings(OWNER)).skipped).toEqual(['a']);

    const corrected = fakeServer([{ ...original, weightKg: 69, revision: 2 }]);
    await syncWeight(deps(health, corrected));
    expect(corrected.importEntry).not.toHaveBeenCalled();
    expect((await loadHealthSettings(OWNER)).skipped).toEqual(['a']);
  });

  it('forgets a skipped copy once the health store no longer holds it', async () => {
    await turnOn({ write: false, skipped: ['gone'] });
    await syncWeight(deps(fakeHealthStore(), fakeServer()));
    expect((await loadHealthSettings(OWNER)).skipped).toEqual([]);
  });

  it('keeps a removal that failed, and tries it again', async () => {
    const health = fakeHealthStore();
    await turnOn();
    await syncWeight(deps(health, fakeServer([typed(1)])));
    const gone = fakeServer([{ ...typed(1), deletedAt: '2027-01-11T11:00:00.000Z', revision: 2 }]);
    health.remove.mockRejectedValueOnce(new Error('provider died'));
    expect(await syncWeight(deps(health, gone))).toMatchObject({ state: 'error' });
    expect(Object.keys((await loadHealthSettings(OWNER)).exported)).toEqual([typed(1).id]);
    expect(await syncWeight(deps(health, gone))).toMatchObject({ state: 'done', removed: 1 });
    expect(health.records()).toEqual([]);
  });

  it('leaves the health store alone after Stop, though the start date is kept', async () => {
    await turnOn({ read: false, write: false });
    const health = fakeHealthStore();
    expect(await syncWeight(deps(health, fakeServer([typed(1)])))).toMatchObject({ state: 'off' });
    expect(health.availability).not.toHaveBeenCalled();
  });

  it('keeps each account its own choice on a shared phone', async () => {
    await turnOn();
    const other = '00000000-0000-4000-8000-0000000000ff';
    expect(await loadHealthSettings(other)).toMatchObject({ read: false, write: false });
    const health = fakeHealthStore();
    const out = await syncWeight(deps(health, fakeServer([typed(1)]), { ownerId: other }));
    expect(out).toMatchObject({ state: 'off' });
    expect(health.write).not.toHaveBeenCalled();
  });
});
