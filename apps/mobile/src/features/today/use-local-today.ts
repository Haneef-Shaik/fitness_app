import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { addDays, instantAtLocalTime, localDateAt } from '@fitlog/domain';

/**
 * The member's local date, refreshed at local midnight and whenever the app comes to the foreground (PRD 11.3).
 * A timer that fires late (the phone slept) is corrected by the foreground check.
 */
export function useLocalToday(timezone: string): string {
  const [date, setDate] = useState(() => localDateAt(new Date(), timezone));
  useEffect(() => {
    const refresh = () => setDate(localDateAt(new Date(), timezone));
    refresh();
    const midnight = Date.parse(instantAtLocalTime(addDays(date, 1), timezone, 0, 0));
    const timer = setTimeout(refresh, Math.max(1_000, midnight - Date.now() + 1_000));
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [date, timezone]);
  return date;
}
