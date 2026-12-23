import { notificationDestination, type AppNotification } from '@fitlog/domain';
import type { Href } from 'expo-router';
import type { CopyKey } from '@/lib/i18n';

export const noticeCopy: Record<AppNotification['kind'], { title: CopyKey; body: CopyKey }> = {
  export_ready: { title: 'notificationExportReady', body: 'notificationExportReadyBody' },
  export_failed: { title: 'notificationExportFailed', body: 'notificationExportFailedBody' },
  ai_ready: { title: 'notificationAiReady', body: 'notificationAiReadyBody' },
  ai_failed: { title: 'notificationAiFailed', body: 'notificationAiFailedBody' },
};

/**
 * Where a notice opens: a food analysis opens its review screen (AI-3); both export destinations open Settings, where the
 * member's data exports live. An unknown destination opens nothing.
 */
export function noticeRoute(destination: string): Href | null {
  const target = notificationDestination(destination);
  if (!target) return null;
  if (target.screen === 'food-analysis')
    return { pathname: '/food-ai-analysis', params: { id: target.id } };
  return '/settings';
}
