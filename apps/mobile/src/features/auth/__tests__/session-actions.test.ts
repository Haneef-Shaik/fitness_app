import { removalMark, removedSince } from '@/data/copy-removals';
import { rewriteInTurn, trackClose } from '@/data/store-closing';
import { deviceAdmits, firstRun, forgetAccount } from '../session-actions';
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
  clear: jest.fn(async () => {}),
  park: jest.fn(async () => 0),
  restoreParked: jest.fn(async () => 0),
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

describe('the refusal marker and the admission marker meet (D17)', () => {
  it('a refusal outranks an admission marker that is still set', async () => {
    await firstRun.markAdmitted(OWNER);
    await firstRun.markRefused(OWNER);
    await expect(deviceAdmits(OWNER)).resolves.toBe(false);
    expect(mockCache.open).not.toHaveBeenCalled();
  });

  it('when the refusal marker cannot be read, the device falls back on its other evidence (known behaviour, pinned)', async () => {
    await firstRun.markAdmitted(OWNER);
    jest.spyOn(firstRun, 'wasRefused').mockRejectedValueOnce(new Error('store unreadable'));
    await expect(deviceAdmits(OWNER)).resolves.toBe(true);
  });
});

describe('forgetting an account the server took back (D17)', () => {
  it('clears its cache, its admission and its eligibility draft, and closes the cache', async () => {
    await firstRun.markAdmitted(OWNER);
    const cache = cacheHolding({ __profile: { id: OWNER } });
    mockCache.open.mockResolvedValue(cache);
    await forgetAccount(OWNER);
    // The unsent sets are parked, never wiped (D17 follow-up): the cache's park clears the rest.
    expect(cache.park).toHaveBeenCalledTimes(1);
    expect(cache.clear).not.toHaveBeenCalled();
    expect(cache.close).toHaveBeenCalled();
    expect(await firstRun.wasAdmitted(OWNER)).toBe(false);
  });

  it('an account the server confirmed erased is cleared outright, parked sets included', async () => {
    const cache = cacheHolding({ __profile: { id: OWNER } });
    mockCache.open.mockResolvedValue(cache);
    await forgetAccount(OWNER, { erased: true });
    expect(cache.clear).toHaveBeenCalledTimes(1);
    expect(cache.park).not.toHaveBeenCalled();
  });

  it('the cached profile of a refused account admits nothing, even if the cache was never cleared', async () => {
    const cache = cacheHolding({ __profile: { id: OWNER } });
    cache.park.mockRejectedValue(new Error('disk full'));
    mockCache.open.mockResolvedValue(cache);
    await expect(forgetAccount(OWNER)).rejects.toThrow('disk full');
    expect(await deviceAdmits(OWNER)).toBe(false);
  });

  it('forgets one account only', async () => {
    const OTHER = '00000000-0000-4000-8000-000000000002';
    await firstRun.markAdmitted(OTHER);
    mockCache.open.mockResolvedValue(cacheHolding(null));
    await forgetAccount(OWNER);
    expect(await firstRun.wasAdmitted(OTHER)).toBe(true);
    expect(mockCache.open).toHaveBeenCalledWith(OWNER);
  });

  it('being admitted again lifts the refusal', async () => {
    mockCache.open.mockResolvedValue(cacheHolding(null));
    await forgetAccount(OWNER);
    await firstRun.markAdmitted(OWNER);
    expect(await deviceAdmits(OWNER)).toBe(true);
  });
});

describe('the order of forgetting', () => {
  it('erases only after a rewrite of the file that was already running, so it cannot write the data back', async () => {
    const order: string[] = [];
    const cache = cacheHolding({});
    cache.clear.mockImplementation(async () => void order.push('erase'));
    mockCache.open.mockResolvedValue(cache);
    let release!: () => void;
    const rewrite = rewriteInTurn(OWNER, async () => {
      await new Promise<void>((resolve) => (release = resolve));
      order.push('rewrite');
    });
    const forgetting = forgetAccount(OWNER, { erased: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual([]);
    release();
    await Promise.all([rewrite, forgetting]);
    expect(order).toEqual(['rewrite', 'erase']);
  });

  it('waits for the open store of the account to close before it clears the cache', async () => {
    const order: string[] = [];
    let closed: () => void = () => {};
    trackClose(
      OWNER,
      new Promise<void>((resolve) => {
        closed = () => {
          order.push('store closed');
          resolve();
        };
      }),
    );
    const cache = cacheHolding(null);
    cache.park.mockImplementation(async () => {
      order.push('cache cleared');
      return 0;
    });
    mockCache.open.mockResolvedValue(cache);
    const done = forgetAccount(OWNER);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual([]);
    closed();
    await done;
    expect(order).toEqual(['store closed', 'cache cleared']);
  });

  it('still clears everything when the refusal could not be written, and reports the failure', async () => {
    const cache = cacheHolding(null);
    mockCache.open.mockResolvedValue(cache);
    const original = firstRun.markRefused;
    const failing = jest.spyOn(firstRun, 'markRefused').mockRejectedValue(new Error('keychain'));
    try {
      await expect(forgetAccount(OWNER)).rejects.toThrow('keychain');
      expect(cache.park).toHaveBeenCalledTimes(1);
    } finally {
      failing.mockRestore();
      expect(firstRun.markRefused).toBe(original);
    }
  });
});

it('records the removal before anything is cleared, so a save under way writes nothing (G19.cold)', async () => {
  const mark = removalMark();
  const done = forgetAccount(OWNER).catch(() => undefined);
  expect(removedSince(mark, OWNER)).toBe(true);
  await done;
});
