import { useEffect } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useDevicePreference } from '@/features/progress/use-device-preference';

/** AP-5: kept on this phone only; off until the member turns it on. */
export const KEEP_AWAKE_KEY = 'fitlog.keepAwake.v1';
const TAG = 'fitlog-workout';

export const useKeepAwakePreference = () =>
  useDevicePreference<boolean>(KEEP_AWAKE_KEY, (raw) => raw === true, false);

/** Stops the screen from sleeping while `active`, and lets it sleep again when it is not or the caller goes away. */
export function useKeepScreenAwake(active: boolean) {
  useEffect(() => {
    if (!active) return;
    // A phone that cannot hold the screen awake just sleeps as usual; nothing the member is doing depends on it.
    const held = activateKeepAwakeAsync(TAG).catch(() => undefined);
    return () => {
      // Released only after the hold has landed, so a quick leave cannot be overtaken by it.
      void held.then(() => deactivateKeepAwake(TAG)).catch(() => undefined);
    };
  }, [active]);
}
