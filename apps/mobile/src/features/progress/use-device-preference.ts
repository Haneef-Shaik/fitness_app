import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// One value per key for the whole app, so a screen that saves (Customise Today, Body fields) updates every mounted
// screen that reads it (Today, Progress) at once. A read only lands if nothing was saved while it was in flight.
const values = new Map<string, unknown>();
const versions = new Map<string, number>();
const listeners = new Map<string, Set<() => void>>();
function publish(key: string, value: unknown) {
  values.set(key, value);
  versions.set(key, (versions.get(key) ?? 0) + 1);
  listeners.get(key)?.forEach((notify) => notify());
}

/**
 * A display preference kept on this device (the Today layout, the tracked body fields). It holds names only, never
 * health values. A value that cannot be read is the fallback; one that cannot be written stays on screen and says so.
 */
export function useDevicePreference<T>(key: string, parse: (raw: unknown) => T, fallback: T) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [saveFailed, setSaveFailed] = useState(false);
  const parser = useRef(parse);
  useEffect(() => {
    const set = listeners.get(key) ?? new Set<() => void>();
    set.add(rerender);
    listeners.set(key, set);
    const started = versions.get(key) ?? 0;
    let active = true;
    AsyncStorage.getItem(key)
      .then((raw) => {
        if (!active || (versions.get(key) ?? 0) !== started) return;
        let parsed: unknown = null;
        try {
          parsed = raw === null ? null : JSON.parse(raw);
        } catch {
          parsed = null;
        }
        publish(key, raw === null ? undefined : parser.current(parsed));
      })
      // Unreadable storage leaves the fallback on screen, which is a valid layout.
      .catch(() => undefined);
    return () => {
      active = false;
      set.delete(rerender);
    };
  }, [key]);
  const save = useCallback(
    async (next: T) => {
      publish(key, next);
      try {
        await AsyncStorage.setItem(key, JSON.stringify(next));
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
    },
    [key],
  );
  const stored = values.get(key);
  return { value: stored === undefined ? fallback : (stored as T), save, saveFailed };
}
