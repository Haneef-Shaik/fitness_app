import { createErasurePending } from '../erasure-pending';

const account = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KEY = 'fitlog.erasure-pending';
function memoryStore() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: async (key: string) => kept.get(key) ?? null,
    setItem: async (key: string, value: string) => void kept.set(key, value),
    removeItem: async (key: string) => void kept.delete(key),
  };
}

it('keeps every account when two are added at once, and each only once', async () => {
  const pending = createErasurePending(memoryStore());
  await Promise.all([pending.add(account(1)), pending.add(account(2)), pending.add(account(1))]);
  await expect(pending.list()).resolves.toEqual([account(2), account(1)]);
});

it('leaves no value behind once the last account is removed', async () => {
  const store = memoryStore();
  const pending = createErasurePending(store);
  await pending.add(account(1));
  await pending.remove(account(1));
  expect(store.kept.has(KEY)).toBe(false);
});

it('keeps only the newest twenty', async () => {
  const pending = createErasurePending(memoryStore());
  for (let n = 1; n <= 21; n += 1) await pending.add(account(n));
  const kept = await pending.list();
  expect(kept).toHaveLength(20);
  expect(kept[0]).toBe(account(2));
});

it.each(['not json', '{"a":1}', '["not-an-account", 7, null]'])(
  'reads a damaged value (%s) as empty',
  async (value) => {
    const store = memoryStore();
    await store.setItem(KEY, value);
    await expect(createErasurePending(store).list()).resolves.toEqual([]);
  },
);

it('fails soft when the store cannot be read or written, and the next write still runs', async () => {
  const store = memoryStore();
  let broken = true;
  const flaky = {
    getItem: (key: string) => (broken ? Promise.reject(new Error('locked')) : store.getItem(key)),
    setItem: (key: string, value: string) =>
      broken ? Promise.reject(new Error('locked')) : store.setItem(key, value),
    removeItem: store.removeItem,
  };
  const pending = createErasurePending(flaky);
  await expect(pending.add(account(1))).resolves.toBeUndefined();
  await expect(pending.list()).resolves.toEqual([]);
  broken = false;
  await pending.add(account(2));
  await expect(pending.list()).resolves.toEqual([account(2)]);
});
