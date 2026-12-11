/**
 * PRD §19.3 (SC-3): saved content shown during a failed refresh says when it was last updated. The member store keeps the
 * time of the last successful remote load, writes it in the same durable write as the data it loaded, and reads it back on
 * a cold start, so an offline launch still has it.
 */
import { createMemberStore, LAST_LOADED_KEY } from '../member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../types';

const profile: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const T1 = Date.parse('2026-12-05T06:00:00Z');
const T2 = Date.parse('2026-12-05T07:30:00Z');

function fixtures() {
  let n = 10;
  const uuid = () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`;
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: jest.fn(async () => saved),
    write: jest.fn(async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    }),
    close: jest.fn(async () => {}),
    clear: jest.fn(async () => {
      saved = null;
    }),
  };
  const transport = {
    load: jest.fn(async () => emptyMemberData()),
    send: jest.fn(async () => ({})),
  };
  let now = T1;
  const clock = { now: () => now, set: (at: number) => (now = at) };
  return { uuid, cache, transport, clock, saved: () => saved };
}
const offline = () => Promise.reject(new Error('Network request failed'));

describe('last successful remote load (PRD §19.3 "Last updated")', () => {
  it('is unknown before any load', () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    expect(store.getSnapshot().lastLoadedAt).toBeNull();
  });

  it('records the load time in the same durable write as the loaded data', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    await store.initialize();
    expect(store.getSnapshot().lastLoadedAt).toBe('2026-12-05T06:00:00.000Z');
    const last = jest.mocked(f.cache.write).mock.calls.at(-1);
    expect(last?.[2]).toEqual({ [LAST_LOADED_KEY]: '2026-12-05T06:00:00.000Z' });
  });

  it('keeps the time of the last good load when a refresh fails, and says offline', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    await store.initialize();
    f.clock.set(T2);
    f.transport.load.mockImplementationOnce(offline);
    await store.sync();
    expect(store.getSnapshot().offline).toBe(true);
    expect(store.getSnapshot().lastLoadedAt).toBe('2026-12-05T06:00:00.000Z');
  });

  it('reads the time back on a cold start that cannot reach the server', async () => {
    const f = fixtures();
    const first = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    await first.initialize();
    await first.close();
    f.clock.set(T2);
    const cold = createMemberStore(
      profile,
      f.cache,
      { ...f.transport, load: jest.fn(offline) },
      f.uuid,
      { now: f.clock.now },
    );
    await cold.initialize();
    expect(cold.getSnapshot().offline).toBe(true);
    expect(cold.getSnapshot().lastLoadedAt).toBe('2026-12-05T06:00:00.000Z');
  });

  it('reads a cache written before the time was kept as unknown, not as a time', async () => {
    const f = fixtures();
    jest
      .mocked(f.cache.read)
      .mockResolvedValueOnce({ data: emptyMemberData(), operations: [], drafts: {} });
    const store = createMemberStore(
      profile,
      f.cache,
      { ...f.transport, load: jest.fn(offline) },
      f.uuid,
      { now: f.clock.now },
    );
    await store.initialize();
    expect(store.getSnapshot().offline).toBe(true);
    expect(store.getSnapshot().lastLoadedAt).toBeNull();
  });

  it.each([
    ['a number', 1733378400000],
    ['text that is not a date', 'yesterday'],
    ['an object', { at: '2026-12-05T06:00:00Z' }],
    ['an empty string', ''],
  ])('reads a stored value that is %s as unknown', async (_label, value) => {
    const f = fixtures();
    jest.mocked(f.cache.read).mockResolvedValueOnce({
      data: emptyMemberData(),
      operations: [],
      drafts: { [LAST_LOADED_KEY]: value },
    });
    const store = createMemberStore(
      profile,
      f.cache,
      { ...f.transport, load: jest.fn(offline) },
      f.uuid,
      { now: f.clock.now },
    );
    await store.initialize();
    expect(store.getSnapshot().lastLoadedAt).toBeNull();
  });

  it('does not move the time when the loaded copy could not be written', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    await store.initialize();
    f.clock.set(T2);
    jest.mocked(f.cache.write).mockRejectedValueOnce(new Error('Storage full'));
    await store.sync();
    expect(store.getSnapshot().error).toBe('Storage full');
    expect(store.getSnapshot().lastLoadedAt).toBe('2026-12-05T06:00:00.000Z');
    expect(f.saved()?.drafts[LAST_LOADED_KEY]).toBe('2026-12-05T06:00:00.000Z');
  });

  it('shows the new time only after the write that holds it is acknowledged', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    await store.initialize();
    f.clock.set(T2);
    let release: () => void = () => {};
    jest.mocked(f.cache.write).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const pending = store.sync();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jest.mocked(f.cache.write).mock.calls.at(-1)?.[2]).toEqual({
      [LAST_LOADED_KEY]: '2026-12-05T07:30:00.000Z',
    });
    expect(store.getSnapshot().lastLoadedAt).toBe('2026-12-05T06:00:00.000Z');
    release();
    await pending;
    expect(store.getSnapshot().lastLoadedAt).toBe('2026-12-05T07:30:00.000Z');
  });

  it('keeps the time through other durable writes, such as a saved draft', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    await store.initialize();
    await store.saveDraft('note', 'x');
    expect(f.saved()?.drafts).toEqual({
      [LAST_LOADED_KEY]: '2026-12-05T06:00:00.000Z',
      note: 'x',
    });
    expect(store.getSnapshot().lastLoadedAt).toBe('2026-12-05T06:00:00.000Z');
  });

  it('forgets the time when the cache is cleared', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid, { now: f.clock.now });
    await store.initialize();
    await store.clear();
    expect(store.getSnapshot().lastLoadedAt).toBeNull();
  });
});
