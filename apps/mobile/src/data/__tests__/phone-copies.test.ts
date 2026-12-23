import { createFirstRun } from '@/features/auth/first-run';
import { OWNER, memoryStore } from '@/features/auth/__tests__/support';
import { forgetAccount } from '@/features/auth/session-actions';
import { removalMark, removedSince } from '../copy-removals';
import { dropPhoneCopies } from '../phone-copies';
import { trackClose } from '../store-closing';
import { emptyMemberData } from '../types';

// G19.cold: what may be opened from this phone without the server is removed when the account's session ends: the admission the gate
// opens on, the saved profile, the kept gym links and cards. Work not yet sent and everything else stays in the account's own store.

const mockDevice = memoryStore();
type Saved = { data: unknown; operations: unknown[]; drafts: Record<string, unknown> };
const mockCache: { saved: Saved | null; opened: string[]; slowRead: Promise<void> | null } = {
  saved: null,
  opened: [],
  slowRead: null,
};
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('@/features/auth/device-store', () => ({
  deviceStore: {
    getItem: (key: string) => mockDevice.getItem(key),
    setItem: (key: string, value: string) => mockDevice.setItem(key, value),
    removeItem: (key: string) => mockDevice.removeItem(key),
  },
}));
jest.mock('@/lib/supabase', () => ({ supabase: null }));
jest.mock('@/features/settings/push-device', () => ({ releasePushDevice: async () => {} }));
jest.mock('@/data/cache', () => ({
  openCache: async (userId: string) => {
    mockCache.opened.push(userId);
    return {
      read: async () => {
        const saved = mockCache.saved;
        await mockCache.slowRead;
        return saved;
      },
      clear: async () => {
        mockCache.saved = null;
      },
      write: async (data: unknown, operations: unknown[], drafts: Record<string, unknown>) => {
        mockCache.saved = { data, operations, drafts };
      },
      close: async () => {},
    };
  },
}));

const record = createFirstRun(mockDevice);
const operation = { id: 'unsent' };
const full = (): Saved => ({
  data: emptyMemberData(),
  operations: [operation],
  drafts: {
    __profile: { id: OWNER },
    'gym-linked:v1': { userId: OWNER },
    'gym-card:v1:abc': { card: 1 },
    'gym-card:v1:def': { card: 2 },
    'body-entry': { weight: '70' },
    'gym-checkins:v1': [{ kept: true }],
  },
});

beforeEach(async () => {
  mockDevice.kept.clear();
  mockCache.opened = [];
  mockCache.slowRead = null;
  mockCache.saved = full();
  await record.markAdmitted(OWNER);
});

it('removes the admission, the saved profile, the kept links and every kept card', async () => {
  await dropPhoneCopies(OWNER);
  expect(await record.confirmedRecently(OWNER)).toBe(false);
  expect(Object.keys(mockCache.saved!.drafts).sort()).toEqual(['body-entry', 'gym-checkins:v1']);
});

it('keeps the work not yet sent', async () => {
  await dropPhoneCopies(OWNER);
  expect(mockCache.saved!.operations).toEqual([operation]);
});

it('records the removal at once, before any of the clearing has finished', () => {
  const mark = removalMark();
  void dropPhoneCopies(OWNER);
  expect(removedSince(mark, OWNER)).toBe(true);
});

it('waits for the account’s open store to close before it writes', async () => {
  let close!: () => void;
  trackClose(OWNER, new Promise<void>((resolve) => (close = resolve)));
  const dropping = dropPhoneCopies(OWNER);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(mockCache.opened).toEqual([]);
  close();
  await dropping;
  expect(mockCache.opened).toEqual([OWNER]);
});

it('does nothing to a store that holds nothing', async () => {
  mockCache.saved = null;
  await dropPhoneCopies(OWNER);
  expect(mockCache.saved).toBeNull();
});

it('takes the admission but leaves the store alone when the account is already back', async () => {
  await dropPhoneCopies(OWNER, () => true);
  expect(await record.confirmedRecently(OWNER)).toBe(false);
  expect(mockCache.saved!.drafts.__profile).toBeDefined();
});

it('an erasure that comes while the copies are being dropped waits, and nothing is written back after it', async () => {
  let read!: () => void;
  mockCache.slowRead = new Promise<void>((resolve) => (read = resolve));
  const dropping = dropPhoneCopies(OWNER);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const erasing = forgetAccount(OWNER, { erased: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  read();
  await Promise.all([dropping, erasing]);
  expect(mockCache.saved).toBeNull();
});
