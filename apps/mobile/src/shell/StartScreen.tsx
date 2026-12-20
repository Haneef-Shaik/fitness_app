import { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';
import { markStartup } from '@/lib/startup-trace';
import { useStaffSkippedSetup } from '@/features/auth/StaffSetupSkip';
import { AccessPending } from './AccessPending';
import { useShell } from './ShellProvider';
import { startTarget } from './start-target';

/** How long a staff start waits for the gym roles before it opens personal Today, which needs no gym lookup. */
export const START_WAIT_MS = 6000;

/**
 * The app's root route: it sends the account to its own workspace. Gym staff that skipped the member setup (D19) open the
 * gym; the rest open Today. The route gate still decides on arrival, so this only chooses a start, never grants one.
 */
export function StartScreen() {
  const staffStart = useStaffSkippedSetup();
  const { gyms } = useShell();
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!staffStart) return;
    const timer = setTimeout(() => setGaveUp(true), START_WAIT_MS);
    return () => clearTimeout(timer);
  }, [staffStart]);
  const target = startTarget(staffStart, gyms);
  markStartup('start-screen');
  if (target === 'wait' && !gaveUp) return <AccessPending />;
  return <Redirect href={target === 'wait' ? '/today' : target} />;
}
