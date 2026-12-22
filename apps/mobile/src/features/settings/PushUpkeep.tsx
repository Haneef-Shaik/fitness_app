import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { syncPushDevice } from './push-device';

/**
 * Keeps this phone's push registration in step while signed in (PL-6): when the app starts and on each return, so a change
 * of permission in the system settings or a new token is picked up. A failure (offline) is retried on the next return.
 * Renders nothing.
 */
export function PushUpkeep({ sync = syncPushDevice }: { sync?: () => Promise<unknown> }) {
  const latest = useRef(sync);
  useEffect(() => {
    latest.current = sync;
  });
  useEffect(() => {
    const run = () => void latest.current().catch(() => undefined);
    run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => subscription.remove();
  }, []);
  return null;
}
