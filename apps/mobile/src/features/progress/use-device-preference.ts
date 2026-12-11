import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * A display preference kept on this device (the Today layout, the tracked body fields). It holds names only, never
 * health values. A value that cannot be read is the fallback; one that cannot be written stays on screen and says so.
 */
export function useDevicePreference<T>(key: string, parse: (raw: unknown) => T, fallback: T) {
  const [value, setValue] = useState<T>(fallback);
  const [saveFailed, setSaveFailed] = useState(false);
  const parser = useRef(parse);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key)
      .then((raw) => {
        if (!active || raw === null) return;
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = null;
        }
        setValue(parser.current(parsed));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [key]);
  const save = useCallback(
    async (next: T) => {
      setValue(next);
      try {
        await AsyncStorage.setItem(key, JSON.stringify(next));
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
    },
    [key],
  );
  return { value, save, saveFailed };
}
