import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useRootNavigationState, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { notificationDestination } from '@fitlog/domain';
import { noticeRoute } from '@/features/today/notification-text';
import { pushEnabled } from './push-device';

/** The screen a push names, or null for anything that is not one: workout reminders carry none of the inbox's destinations. */
function destinationOf({ request }: Notifications.Notification): string | null {
  const data: unknown = request.content.data;
  if (typeof data !== 'object' || data === null) return null;
  const { destination } = data as { destination?: unknown };
  return typeof destination === 'string' && notificationDestination(destination)
    ? destination
    : null;
}

/** Shown while the app is open too. Every other notification keeps the system's default, which is not to show it then. */
async function whileOpen(notification: Notifications.Notification) {
  const push = destinationOf(notification) !== null;
  return {
    shouldShowBanner: push,
    shouldShowList: push,
    shouldPlaySound: push,
    shouldSetBadge: false,
  };
}

/**
 * What the app does with a push (PL-6): shows it when it arrives while the app is open, and opens its screen when it is
 * pressed, also when that press started the app. Off in a build without push.
 */
export function PushTaps() {
  return pushEnabled() && Platform.OS !== 'web' ? <Taps /> : null;
}

function Taps() {
  const router = useRouter();
  const navigatorReady = Boolean(useRootNavigationState()?.key);
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    Notifications.setNotificationHandler({ handleNotification: whileOpen });
    return () => {
      Notifications.setNotificationHandler(null);
      // The workspace closes when its account leaves (sign-out or refusal). A message shows its own words, so it leaves too.
      Notifications.clearLastNotificationResponse();
      Notifications.dismissAllNotificationsAsync().catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    if (!navigatorReady || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const destination = destinationOf(response.notification);
    const route = destination && noticeRoute(destination);
    if (!route) return;
    // Forgotten first, so the same press cannot open its screen again at the next start.
    Notifications.clearLastNotificationResponse();
    router.push(route);
  }, [navigatorReady, response, router]);
  return null;
}
