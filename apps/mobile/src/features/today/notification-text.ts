import { noticeMessage, notificationDestination, type AppNotification } from '@fitlog/domain';
import type { Href } from 'expo-router';
import { t, type CopyKey } from '@/lib/i18n';

/** Where a message opens. In the inbox itself there is nowhere further to go. */
export const INBOX = '/notifications' satisfies Href;

const noticeCopy: Record<AppNotification['kind'], { title: CopyKey; body: CopyKey }> = {
  export_ready: { title: 'notificationExportReady', body: 'notificationExportReadyBody' },
  export_failed: { title: 'notificationExportFailed', body: 'notificationExportFailedBody' },
  ai_ready: { title: 'notificationAiReady', body: 'notificationAiReadyBody' },
  ai_failed: { title: 'notificationAiFailed', body: 'notificationAiFailedBody' },
  message: { title: 'notificationMessage', body: 'notificationMessageBody' },
};

/** What a notice says: the operator's own words for a message, the app's copy for its kind otherwise. */
export function noticeText(notice: AppNotification): { title: string; body: string } {
  const copy = noticeCopy[notice.kind];
  return noticeMessage(notice) ?? { title: t(copy.title), body: t(copy.body) };
}

/**
 * Where a notice opens: a food analysis opens its review screen (AI-3); both export destinations open Settings, where the
 * member's data exports live; a message opens the inbox. An unknown destination opens nothing.
 */
export function noticeRoute(destination: string): Href | null {
  const target = notificationDestination(destination);
  if (!target) return null;
  if (target.screen === 'food-analysis')
    return { pathname: '/food-ai-analysis', params: { id: target.id } };
  if (target.screen === 'notifications') return INBOX;
  return '/settings';
}
