import * as SecureStore from 'expo-secure-store';
import type { KeyValueStore } from '@/data/onboarding';

/** Encrypted device storage (keychain or keystore) for the onboarding draft: it holds a date of birth. */
export const deviceStore: KeyValueStore = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};
