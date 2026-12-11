import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_LAYOUT, parseLayout, type TodayLayout } from './today-model';

// The Today layout is a display preference kept on this device for each member (B-02). It holds no health data: only
// card names. A layout that cannot be read is the default; a layout that cannot be written stays on screen and says so.

export const layoutKey = (memberId: string) => `fitlog.today.layout.v1.${memberId}`;

export function useTodayLayout(memberId: string) {
  const [layout, setLayout] = useState<TodayLayout>(DEFAULT_LAYOUT);
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(layoutKey(memberId))
      .then((raw) => {
        if (!active || raw === null) return;
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = null;
        }
        setLayout(parseLayout(parsed));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [memberId]);
  const save = useCallback(
    async (next: TodayLayout) => {
      setLayout(next);
      try {
        await AsyncStorage.setItem(layoutKey(memberId), JSON.stringify(next));
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
    },
    [memberId],
  );
  return { layout, save, saveFailed };
}
