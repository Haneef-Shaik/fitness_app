import { forgetRefused } from '../forget-refused';

/** PL-11: what `forgetRefused` writes on the erasure record, apart from the screens. */
const USER = '00000000-0000-4000-8000-000000000001';
const KEY = 'fitlog.erasure-pending';
const mockDevice = new Map<string, string>();
const mockForget = jest.fn<Promise<void>, [string, { erased: boolean }]>();
const mockAsk = jest.fn<Promise<boolean>, [string]>();

jest.mock('../device-store', () => ({
  deviceStore: {
    getItem: async (key: string) => mockDevice.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockDevice.set(key, value),
    removeItem: async (key: string) => void mockDevice.delete(key),
  },
}));
jest.mock('../session-actions', () => ({
  firstRun: { wasRefused: async () => true },
  forgetAccount: (userId: string, options: { erased: boolean }) => mockForget(userId, options),
}));
jest.mock('@/data/erasure-signal', () => ({
  confirmedErased: (userId: string) => mockAsk(userId),
}));

beforeEach(() => {
  mockDevice.clear();
  mockForget.mockReset().mockResolvedValue(undefined);
  mockAsk.mockReset();
});

it('never marks the member told: only the notice on screen does', async () => {
  mockForget.mockRejectedValue(new Error('database is locked'));
  await expect(forgetRefused(USER, true)).resolves.toBe(true);
  expect(JSON.parse(mockDevice.get(KEY) ?? '[]')).toEqual([{ i: USER, e: 1 }]);
});

it('does not put back an account that was finished with while the server was being asked', async () => {
  let answer: (gone: boolean) => void = () => {};
  mockAsk.mockImplementation(
    () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      }),
  );
  const done = forgetRefused(USER, false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  // Told and cleared by another path in the meantime.
  mockDevice.delete(KEY);
  answer(true);
  await expect(done).resolves.toBe(true);
  expect(mockDevice.has(KEY)).toBe(false);
});
