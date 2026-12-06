import { deviceAdmits, firstRun } from '../session-actions';
import { OWNER } from './support';

const mockDevice = new Map<string, string>();
const mockCache = {
  open: jest.fn(),
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('@/lib/supabase', () => ({ supabase: null, requireBackend: () => ({}) }));
jest.mock('@/data/cache', () => ({
  openCache: (...args: unknown[]) => mockCache.open(...args),
}));
jest.mock('../device-store', () => ({
  deviceStore: {
    getItem: async (key: string) => mockDevice.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockDevice.set(key, value);
    },
    removeItem: async (key: string) => {
      mockDevice.delete(key);
    },
  },
}));

const cacheHolding = (drafts: Record<string, unknown> | null) => ({
  read: jest.fn(async () => (drafts ? { data: {}, operations: [], drafts } : null)),
  close: jest.fn(async () => {}),
});

beforeEach(() => {
  mockDevice.clear();
  mockCache.open.mockReset();
});

describe('what a device admits when the server cannot be asked', () => {
  it('admits an account the gate has seen at home, without opening the cache', async () => {
    await firstRun.markAdmitted(OWNER);
    await expect(deviceAdmits(OWNER)).resolves.toBe(true);
    expect(mockCache.open).not.toHaveBeenCalled();
  });

  it('admits an account set up before the gate existed: its member cache holds the profile', async () => {
    const cache = cacheHolding({ __profile: { id: OWNER } });
    mockCache.open.mockResolvedValue(cache);
    await expect(deviceAdmits(OWNER)).resolves.toBe(true);
    expect(cache.close).toHaveBeenCalled();
  });

  it('admits nothing for an account with no marker and no cached profile', async () => {
    for (const drafts of [null, {}, { other: 1 }]) {
      const cache = cacheHolding(drafts);
      mockCache.open.mockResolvedValue(cache);
      await expect(deviceAdmits(OWNER)).resolves.toBe(false);
      expect(cache.close).toHaveBeenCalled();
    }
  });

  it('admits nothing when the cache cannot be opened or read, and still closes it', async () => {
    mockCache.open.mockRejectedValue(new Error('sqlite failed'));
    await expect(deviceAdmits(OWNER)).resolves.toBe(false);
    const broken = {
      read: jest.fn(async () => Promise.reject(new Error('corrupt'))),
      close: jest.fn(async () => {}),
    };
    mockCache.open.mockResolvedValue(broken);
    await expect(deviceAdmits(OWNER)).resolves.toBe(false);
    expect(broken.close).toHaveBeenCalled();
  });
});
