import { createFirstRun } from '../first-run';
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
