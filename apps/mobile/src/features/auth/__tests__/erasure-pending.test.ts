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

const entry = (n: number, flags: object = {}) => ({
  id: account(n),
  erased: false,
  cleared: false,
  told: false,
  ...flags,
});

it('keeps every account when two are added at once, and each only once', async () => {
  const pending = createErasurePending(memoryStore());
  await Promise.all([pending.add(account(1)), pending.add(account(2)), pending.add(account(1))]);
  await expect(pending.list()).resolves.toEqual([entry(2), entry(1)]);
});

it('keeps what is already known of an account when it is added again', async () => {
  const pending = createErasurePending(memoryStore());
  await pending.add(account(1), { erased: true });
  await pending.add(account(1));
  await expect(pending.list()).resolves.toEqual([entry(1, { erased: true })]);
});

it.each([
  ['cleared', 'told'],
  ['told', 'cleared'],
] as const)('drops an account only once it is %s and %s', async (first, second) => {
  const store = memoryStore();
  const pending = createErasurePending(store);
  await pending.add(account(1), { erased: true });
  await pending.update(account(1), { [first]: true });
  await expect(pending.list()).resolves.toEqual([entry(1, { erased: true, [first]: true })]);
  await pending.update(account(1), { [second]: true });
  expect(store.kept.has(KEY)).toBe(false);
});

it('never adds an account by updating it', async () => {
  const store = memoryStore();
  await createErasurePending(store).update(account(1), { erased: true, told: true });
  expect(store.kept.has(KEY)).toBe(false);
});

it('leaves no value behind once the last account is removed', async () => {
  const store = memoryStore();
  const pending = createErasurePending(store);
  await pending.add(account(1));
  await pending.remove(account(1));
  expect(store.kept.has(KEY)).toBe(false);
});

it('keeps only the newest twenty, small enough for the secure store', async () => {
  const store = memoryStore();
  const pending = createErasurePending(store);
  for (let n = 1; n <= 21; n += 1) await pending.add(account(n), { erased: true, cleared: true });
  const kept = await pending.list();
  expect(kept).toHaveLength(20);
  expect(kept[0]?.id).toBe(account(2));
  expect(store.kept.get(KEY)!.length).toBeLessThan(2048);
});

it.each(['not json', '{"a":1}', '["not-an-account", 7, null]', '[{"i":"not-an-account"},{}]'])(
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
  await expect(pending.list()).resolves.toEqual([entry(2)]);
});

it.each(['add', 'update', 'remove'] as const)(
  'writes nothing when %s cannot read the record, so no account is lost',
  async (write) => {
    const store = memoryStore();
    let locked = false;
    const pending = createErasurePending({
      ...store,
      getItem: (key: string) => (locked ? Promise.reject(new Error('locked')) : store.getItem(key)),
    });
    await pending.add(account(1), { erased: true });
    locked = true;
    await pending[write](account(2), { told: true });
    locked = false;
    await expect(pending.list()).resolves.toEqual([entry(1, { erased: true })]);
  },
);
