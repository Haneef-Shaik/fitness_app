import { notificationDestination, type AppNotification } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

export const noticeCopy: Record<AppNotification['kind'], { title: CopyKey; body: CopyKey }> = {
  export_ready: { title: 'notificationExportReady', body: 'notificationExportReadyBody' },
  export_failed: { title: 'notificationExportFailed', body: 'notificationExportFailedBody' },
};

/**
 * Where a notice opens. Both MB-7 destinations are the member's data exports, which live in Settings until the export
 * screens (SC-6) have their own routes; an unknown destination opens nothing.
 */
export function noticeRoute(destination: string): '/settings' | null {
  const target = notificationDestination(destination);
  if (!target) return null;
  return '/settings';
}
