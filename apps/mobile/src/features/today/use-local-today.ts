import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { localDateAt, localDayRange } from '@fitlog/domain';

/**
 * The member's local date, refreshed when the next local day starts and whenever the app comes to the foreground (PRD 11.3).
 * A timer that fires late (the phone slept) is corrected by the foreground check.
 */
export function useLocalToday(timezone: string): string {
  const [date, setDate] = useState(() => localDateAt(new Date(), timezone));
  useEffect(() => {
    const refresh = () => setDate(localDateAt(new Date(), timezone));
    refresh();
    // Not 00:00 on the next date: where the clocks jump over midnight, that time does not exist.
    const nextDay = Date.parse(localDayRange(date, timezone).end);
    const timer = setTimeout(refresh, Math.max(1_000, nextDay - Date.now() + 1_000));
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
