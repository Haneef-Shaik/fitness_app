import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { t } from '@/lib/i18n';
import { requireBackend } from '@/lib/supabase';

/**
 * Registers this phone for transactional pushes (PL-6, PRD 19.3). It never asks for permission: the notification primer
 * (K-06) does that before its own use, and a phone registers only when permission is already granted. A denial removes the
 * registration; the in-app inbox does not depend on any of this.
 *
 * Off unless the build sets EXPO_PUBLIC_PUSH_ENABLED=1: getting a token calls the Expo push service and needs the push
 * credentials OW-16 sets up. A sign-out needs nothing here, because the server ties a registration to its sign-in.
 */
/** The same name as PUSH_CHANNEL in supabase/functions/_shared/push/payload.ts, which every push carries. */
export const PUSH_CHANNEL = 'fitlog-messages';
export const pushEnabled = () => process.env.EXPO_PUBLIC_PUSH_ENABLED === '1';

export interface PushDeps {
  readonly enabled: boolean;
  readonly platform: string;
  readonly projectId: string | undefined;
  readonly api: {
    getPermissionsAsync(): Promise<{ status: string }>;
    getExpoPushTokenAsync(options: { projectId: string }): Promise<{ data: string }>;
    unregisterForNotificationsAsync(): Promise<unknown>;
    setNotificationChannelAsync(
      id: string,
      channel: Notifications.NotificationChannelInput,
    ): Promise<unknown>;
  };
  readonly port: {
    register(token: string, platform: string): Promise<void>;
    unregister(): Promise<void>;
  };
}

export type PushOutcome = 'registered' | 'denied' | 'disabled' | 'unavailable';

const checked = ({ error }: { error: unknown }) => {
  if (error) throw error;
};

export const pushDeps = (): PushDeps => ({
  enabled: pushEnabled(),
  platform: Platform.OS,
  projectId: (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
    ?.projectId,
  api: {
    getPermissionsAsync: () => Notifications.getPermissionsAsync(),
    getExpoPushTokenAsync: (options) => Notifications.getExpoPushTokenAsync(options),
    unregisterForNotificationsAsync: () => Notifications.unregisterForNotificationsAsync(),
    setNotificationChannelAsync: (id, channel) =>
      Notifications.setNotificationChannelAsync(id, channel),
  },
  port: {
    register: async (token, platform) =>
      checked(
        await requireBackend().rpc('push_device_register_v1', {
          p_token: token,
          p_platform: platform,
        }),
      ),
    unregister: async () => checked(await requireBackend().rpc('push_device_unregister_v1')),
  },
});

export async function syncPushDevice(deps: PushDeps = pushDeps()): Promise<PushOutcome> {
  const { platform } = deps;
  if (!deps.enabled || (platform !== 'android' && platform !== 'ios')) return 'disabled';
  if ((await deps.api.getPermissionsAsync()).status !== 'granted') {
    await deps.port.unregister();
    return 'denied';
  }
  if (!deps.projectId) return 'unavailable';
  // Before the phone can be sent anything: without this channel a push shows under a fallback one that is not private.
  if (platform === 'android')
    await deps.api.setNotificationChannelAsync(PUSH_CHANNEL, {
      name: t('pushChannel'),
      importance: Notifications.AndroidImportance.HIGH,
      // A message carries its own words: a phone set to hide sensitive content does not show them while locked.
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  let token: string;
  try {
    token = (await deps.api.getExpoPushTokenAsync({ projectId: deps.projectId })).data;
  } catch {
    // A build without push credentials (or offline) has no token: in-app notices still work; tried again on the next return.
    return 'unavailable';
  }
  await deps.port.register(token, platform);
  return 'registered';
}

/**
 * Sign-out. The server removes the registration with the sign-in, but a sign-out that cannot reach the server still ends on
 * the phone (auth-js drops the local session), so the phone also stops receiving on its own side: the record is removed if the
 * server answers, and the device is unregistered for notifications either way. Never throws: sign-out must go on.
 */
export async function releasePushDevice(deps: PushDeps = pushDeps()): Promise<void> {
  if (!deps.enabled || (deps.platform !== 'android' && deps.platform !== 'ios')) return;
  await deps.port.unregister().catch(() => undefined);
  await deps.api.unregisterForNotificationsAsync().catch(() => undefined);
}
