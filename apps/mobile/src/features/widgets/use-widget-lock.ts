import { useDevicePreference } from '@/features/progress/use-device-preference';

/** AP-8: per account and per phone; details stay off the lock screen until the member chooses. It holds no figure. */
export const widgetLockKey = (userId: string) => `fitlog.widgetLockDetails.v1.${userId}`;

export const useWidgetLockPreference = (userId: string) =>
  useDevicePreference<boolean>(widgetLockKey(userId), (raw) => raw === true, false);
