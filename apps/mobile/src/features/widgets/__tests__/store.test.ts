import { deviceStore } from '@/features/auth/device-store';
import type { WidgetSnapshot } from '../snapshot';
import { readSnapshot, saveSnapshot, SNAPSHOT_KEY } from '../store';
import { NOW, TODAY, USER, ZONE } from './fixtures';

jest.mock('@/features/auth/device-store', () => ({
  deviceStore: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));

const store = jest.mocked(deviceStore);

beforeEach(() => jest.resetAllMocks());

describe('the saved widget snapshot', () => {
  it('reads back what was saved', async () => {
    const snapshot: WidgetSnapshot = {
      version: 1,
      userId: USER,
      date: TODAY,
      timezone: ZONE,
      locale: 'en',
      asOf: NOW.toISOString(),
      workout: { state: 'none' },
      protein: { grams: null, target: 140, incomplete: false },
      lockDetails: false,
    };
    await saveSnapshot(snapshot);
    const [key, raw] = store.setItem.mock.calls[0]!;
    expect(key).toBe(SNAPSHOT_KEY);
    store.getItem.mockResolvedValue(raw);
    await expect(readSnapshot()).resolves.toEqual(snapshot);
  });

  it('is removed when the account leaves', async () => {
    await saveSnapshot(null);
    expect(store.removeItem).toHaveBeenCalledWith(SNAPSHOT_KEY);
    expect(store.setItem).not.toHaveBeenCalled();
  });

  it('is overwritten with nothing when it cannot be deleted', async () => {
    store.removeItem.mockRejectedValue(new Error('keystore'));
    await saveSnapshot(null);
    expect(store.setItem).toHaveBeenCalledWith(SNAPSHOT_KEY, '');
  });

  it('reads as nothing saved when the store refuses', async () => {
    store.getItem.mockRejectedValue(new Error('keystore'));
    await expect(readSnapshot()).resolves.toBeNull();
  });

  it('reads an overwritten copy as nothing saved', async () => {
    store.getItem.mockResolvedValue('');
    await expect(readSnapshot()).resolves.toBeNull();
  });
});
