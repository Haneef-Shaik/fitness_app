import * as SecureStore from 'expo-secure-store';
import type { KeyValueStore } from '@/data/onboarding';

/** Encrypted device storage (keychain or keystore) for the onboarding draft: it holds a date of birth. */
export const deviceStore: KeyValueStore = {
  getItem: (key) => SecureStore.getItemAsync(key),
  // This device only: the keychain entry does not move to another device in a backup (it holds a date of birth).
  setItem: (key, value) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};
