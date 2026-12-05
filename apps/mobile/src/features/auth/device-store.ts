import type { KeyValueStore } from '@/data/onboarding';

/** The web build has no encrypted store, so the draft is held for the page's life only and is gone on reload. */
const memory = new Map<string, string>();
export const deviceStore: KeyValueStore = {
  getItem: (key) => Promise.resolve(memory.get(key) ?? null),
  setItem: (key, value) => {
    memory.set(key, value);
    return Promise.resolve();
  },
  removeItem: (key) => {
    memory.delete(key);
    return Promise.resolve();
  },
};
