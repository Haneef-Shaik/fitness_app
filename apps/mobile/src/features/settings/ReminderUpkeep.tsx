import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { resyncReminders, type ReminderOutcome } from './reminder-sync';

/** How often a return to the app re-plans the reminders. The plan covers 14 days, so this keeps it full. */
export const UPKEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Keeps this phone's workout reminders planned (PRD 19.3: they follow the saved days, time and opt-out). The plan only
 * reaches 14 days ahead, so it is renewed when the signed-in app starts and on a return to the app once the interval
 * has passed. A failure (offline) or a missing permission is retried on the next return. Renders nothing.
 */
export function ReminderUpkeep({
  resync = resyncReminders,
  now = Date.now,
}: {
  resync?: (timeZone: string) => Promise<ReminderOutcome>;
  now?: () => number;
}) {
  const { profile } = useMember();
  const zone = profile.timezone;
  const last = useRef<number | null>(null);
  const running = useRef(false);
  const options = useRef({ resync, now });
  useEffect(() => {
    options.current = { resync, now };
  });
  useEffect(() => {
    const run = () => {
      const { resync: plan, now: clock } = options.current;
      if (running.current) return;
      if (last.current !== null && clock() - last.current < UPKEEP_INTERVAL_MS) return;
      running.current = true;
      plan(zone)
        .then((outcome) => {
          // Without permission nothing was planned: try again on the next return (say, from the system settings).
          if (outcome !== 'blocked') last.current = clock();
        })
        .catch(() => undefined)
        .finally(() => {
          running.current = false;
        });
    };
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => sub.remove();
  }, [zone]);
  return null;
}
