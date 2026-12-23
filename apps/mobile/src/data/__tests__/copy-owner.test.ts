import { noteHolder, noteOwed, owedAccounts, settleOwed } from '../copy-owner';

// AP-6, PRD 20.1.1: whose downloads are on the phone and which of them still have to go survive a kill and a failed write.

const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const KEY = 'fitlog.offline-copies';
const mockValues = new Map<string, string>();
let mockBroken = false;
let mockReadBroken = false;
jest.mock('@/features/auth/device-store', () => ({
  deviceStore: {
    getItem: async (key: string) => {
      if (mockBroken || mockReadBroken) throw new Error('keychain locked');
      return mockValues.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => {
      if (mockBroken) throw new Error('keychain locked');
      mockValues.set(key, value);
    },
    removeItem: async (key: string) => void mockValues.delete(key),
  },
}));

beforeEach(() => {
  mockValues.clear();
  mockBroken = false;
  mockReadBroken = false;
});

it('owes nothing for the first account and for the same account again', async () => {
  expect(await noteHolder(A)).toEqual([]);
  expect(await noteHolder(A)).toEqual([]);
});

it('owes the earlier account when another one signs in, however the first session ended', async () => {
  await noteHolder(A);
  expect(await noteHolder(B)).toEqual([A]);
  expect(await owedAccounts()).toEqual([A]);
});

it('keeps a clear owed until it is settled', async () => {
  await noteOwed(A);
  expect(await owedAccounts()).toEqual([A]);
  await settleOwed(A);
  expect(await owedAccounts()).toEqual([]);
});

it('drops what an account owed once it is the one signed in again', async () => {
  await noteOwed(A);
  expect(await noteHolder(A)).toEqual([]);
  expect(await owedAccounts()).toEqual([]);
});

it('does not lose one change to another made at the same moment', async () => {
  await Promise.all([noteOwed(A), noteOwed(B)]);
  expect([...(await owedAccounts())].sort()).toEqual([A, B]);
});

it('starts again from nothing on a record it cannot read', async () => {
  mockValues.set(KEY, '{"holder":"../x","owed":["nonsense",5]}');
  expect(await owedAccounts()).toEqual([]);
  mockValues.set(KEY, 'not json');
  expect(await noteHolder(B)).toEqual([]);
});

it('fails soft when the phone cannot store it', async () => {
  mockBroken = true;
  await expect(noteOwed(A)).resolves.toBeUndefined();
  await expect(noteHolder(B)).resolves.toEqual([]);
  await expect(owedAccounts()).resolves.toEqual([]);
});

it('writes nothing over a record it could not read just then, so the earlier account is still owed later', async () => {
  await noteHolder(A);
  mockReadBroken = true;
  await noteHolder(B);
  await noteOwed(B);
  mockReadBroken = false;
  expect(await noteHolder(B)).toEqual([A]);
});
