import { CONFIRMED_MAX_AGE_MS, createFirstRun } from '../first-run';
import { OWNER, memoryStore } from './support';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

const OTHER = '00000000-0000-4000-8000-000000000002';

// The admitted marker is what lets a cold start with no network open from the member cache (SC-5-fix1 proved on a device that
// it is written and read back correctly; these pin that down in unit tests).
describe('the admitted marker', () => {
  it('is absent until written, present after, and gone after the server answers with anything but home', async () => {
    const store = memoryStore();
    const run = createFirstRun(store);
    expect(await run.wasAdmitted(OWNER)).toBe(false);
    await run.markAdmitted(OWNER);
    expect(await run.wasAdmitted(OWNER)).toBe(true);
    await run.unmarkAdmitted(OWNER);
    expect(await run.wasAdmitted(OWNER)).toBe(false);
    expect(store.kept.size).toBe(0);
  });

  it('is one account only: the marker of one account never admits another', async () => {
    const run = createFirstRun(memoryStore());
    await run.markAdmitted(OWNER);
    expect(await run.wasAdmitted(OTHER)).toBe(false);
    await run.unmarkAdmitted(OTHER);
    expect(await run.wasAdmitted(OWNER)).toBe(true);
  });

  it('is read back from a second instance over the same store (a relaunch)', async () => {
    const store = memoryStore();
    await createFirstRun(store).markAdmitted(OWNER);
    expect(await createFirstRun(store).wasAdmitted(OWNER)).toBe(true);
  });

  it('admits only the exact stored value', async () => {
    const store = memoryStore();
    const run = createFirstRun(store);
    await run.markAdmitted(OWNER);
    const [key] = [...store.kept.keys()];
    for (const other of ['0', 'true', '', ' 1']) {
      store.kept.set(key as string, other);
      expect(await run.wasAdmitted(OWNER)).toBe(false);
    }
  });

  it('is removed with the first-run position on sign-out, and survives advancing the first run', async () => {
    const run = createFirstRun(memoryStore());
    await run.markAdmitted(OWNER);
    await run.begin(OWNER);
    await run.advance(OWNER, 'plan');
    expect(await run.wasAdmitted(OWNER)).toBe(true);
    await run.clear(OWNER);
    expect(await run.wasAdmitted(OWNER)).toBe(false);
    expect(await run.current(OWNER)).toBe('finished');
  });

  it('refuses an id that is not an account id, so no stray key is written or read', async () => {
    const store = memoryStore();
    const run = createFirstRun(store);
    expect(() => run.markAdmitted('../../x')).toThrow('Invalid account');
    await expect(run.wasAdmitted('')).rejects.toThrow('Invalid account');
    expect(store.kept.size).toBe(0);
  });
});

describe('the recent admission the gate may open on before the server answers (G19.cold)', () => {
  const T0 = Date.parse('2026-12-23T05:00:00.000Z');
  async function admitted() {
    const store = memoryStore();
    const run = createFirstRun(store);
    await run.markAdmitted(OWNER, () => T0);
    return { store, run };
  }

  it('holds from the admission to the maximum age, per account', async () => {
    const { run } = await admitted();
    expect(await run.confirmedRecently(OWNER, () => T0 + CONFIRMED_MAX_AGE_MS)).toBe(true);
    expect(await run.confirmedRecently(OWNER, () => T0 + CONFIRMED_MAX_AGE_MS + 1)).toBe(false);
    expect(await run.confirmedRecently(OTHER, () => T0)).toBe(false);
  });

  it('allows five minutes of a clock that went back, and no more', async () => {
    const { run } = await admitted();
    expect(await run.confirmedRecently(OWNER, () => T0 - 5 * 60_000)).toBe(true);
    expect(await run.confirmedRecently(OWNER, () => T0 - 5 * 60_000 - 1)).toBe(false);
  });

  it.each(['unmarkAdmitted', 'unconfirm', 'clear', 'markRefused'] as const)(
    'is gone after %s',
    async (action) => {
      const { run } = await admitted();
      await run[action](OWNER);
      expect(await run.confirmedRecently(OWNER, () => T0)).toBe(false);
    },
  );

  it('unconfirm keeps the admission an offline start reads', async () => {
    const { run } = await admitted();
    await run.unconfirm(OWNER);
    expect(await run.wasAdmitted(OWNER)).toBe(true);
  });

  it('refuses a record it cannot read', async () => {
    const { store, run } = await admitted();
    await store.setItem(`fitlog.firstrun.${OWNER}.confirmed`, 'yesterday');
    expect(await run.confirmedRecently(OWNER, () => T0)).toBe(false);
  });
});

describe('each guard of the recent admission on its own', () => {
  const T0 = Date.parse('2026-12-23T05:00:00.000Z');
  const now = () => T0;
  const fresh = new Date(T0).toISOString();
  it.each([
    ['a refusal beside a fresh record', { activated: '1', confirmed: fresh, refused: '1' }],
    ['a record with no admission', { confirmed: fresh }],
  ])('refuses %s', async (_name, values) => {
    const store = memoryStore();
    for (const [name, value] of Object.entries(values))
      await store.setItem(`fitlog.firstrun.${OWNER}.${name}`, value);
    expect(await createFirstRun(store).confirmedRecently(OWNER, now)).toBe(false);
  });

  it.each(['unmarkAdmitted', 'clear', 'markRefused'] as const)(
    '%s removes the record itself',
    async (action) => {
      const store = memoryStore();
      const run = createFirstRun(store);
      await run.markAdmitted(OWNER, now);
      await run[action](OWNER);
      expect(await store.getItem(`fitlog.firstrun.${OWNER}.confirmed`)).toBeNull();
    },
  );
});

describe('an admission overtaken by a refusal while it is being written (G19.cold)', () => {
  it('writes nothing more, so the refusal stands', async () => {
    const kept = memoryStore();
    let wanted = true;
    let refused: Promise<void> | null = null;
    const record = createFirstRun({
      getItem: (key) => kept.getItem(key),
      removeItem: (key) => kept.removeItem(key),
      setItem: (key, value) => {
        const write = kept.setItem(key, value);
        // The refusal arrives between the admission's first write and its next.
        if (key.endsWith('.activated') && !refused) {
          wanted = false;
          refused = createFirstRun(kept).markRefused(OWNER);
        }
        return write;
      },
    });
    await record.markAdmitted(OWNER, Date.now, () => wanted);
    await refused;
    expect(await record.wasRefused(OWNER)).toBe(true);
    expect(await record.confirmedRecently(OWNER)).toBe(false);
  });
});
