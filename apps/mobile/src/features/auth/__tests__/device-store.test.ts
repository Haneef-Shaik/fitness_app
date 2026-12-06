import { deviceStore } from '../device-store.native';

const mockSecure = {
  getItemAsync: jest.fn(async (_key: string): Promise<string | null> => 'v'),
  setItemAsync: jest.fn(async (_key: string, _value: string, _options?: object) => {}),
  deleteItemAsync: jest.fn(async (_key: string) => {}),
};
jest.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => mockSecure.getItemAsync(key),
  setItemAsync: (key: string, value: string, options?: object) =>
    mockSecure.setItemAsync(key, value, options),
  deleteItemAsync: (key: string) => mockSecure.deleteItemAsync(key),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
}));

describe('the device store on the phone', () => {
  it('keeps values in the keychain or keystore for this device only, so a backup never carries a date of birth', async () => {
    await deviceStore.setItem('k', 'v');
    expect(mockSecure.setItemAsync).toHaveBeenCalledWith('k', 'v', { keychainAccessible: 6 });
    await expect(deviceStore.getItem('k')).resolves.toBe('v');
    await deviceStore.removeItem('k');
    expect(mockSecure.deleteItemAsync).toHaveBeenCalledWith('k');
  });
});
