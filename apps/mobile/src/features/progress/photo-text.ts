import type { ImageUsage, PhotoErrorCode, PhotoView, ProgressPhoto } from '@/data/photos';
import { addDays } from '@fitlog/domain';
import { formatDate, formatNumber, t, tf, type CopyKey } from '@/lib/i18n';

const VIEW: Record<PhotoView, CopyKey> = {
  front: 'photosViewFront',
  side: 'photosViewSide',
  back: 'photosViewBack',
  custom: 'photosViewCustom',
};
export const viewName = (view: PhotoView) => t(VIEW[view]);

/** "1 Dec 2026 · front"; a custom view shows the member's own label. */
export function photoTile(photo: Pick<ProgressPhoto, 'takenOn' | 'view' | 'label'>) {
  return tf('photosTile', {
    date: formatDate(photo.takenOn),
    view: photo.view === 'custom' && photo.label ? photo.label : viewName(photo.view),
  });
}

/** A photo's date must be a real calendar day no later than the member's tomorrow (the server's own rule, photo_save). */
export function photoDateProblem(value: string, today: string): CopyKey | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!parts) return 'bodyErrDate';
  const [y, m, d] = parts.slice(1).map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d)
    return 'bodyErrDate';
  return value > addDays(today, 1) ? 'photosErrDateAhead' : null;
}

const KB = 1_024;
const MB = 1_048_576;
const GB = 1_073_741_824;
/** Storage in the binary units phones show: "36.4 KB", "3 MB", "1.2 GB", with the unit names from the catalog. */
export function storageText(bytes: number) {
  const [size, unit]: [number, CopyKey] =
    bytes >= GB ? [GB, 'photosUnitGb'] : bytes >= MB ? [MB, 'photosUnitMb'] : [KB, 'photosUnitKb'];
  return tf('measureValue', {
    value: formatNumber(bytes / size, { maximumFractionDigits: 1 }),
    unit: t(unit),
  });
}

export function usageText(usage: ImageUsage) {
  return tf('photosUsage', {
    used: storageText(usage.bytes),
    limit: storageText(usage.limitBytes),
    count: formatNumber(usage.assets),
    max: formatNumber(usage.limitAssets),
  });
}

const ERROR: Record<PhotoErrorCode, CopyKey> = {
  too_large: 'photosErrTooLarge',
  storage_full: 'photosErrStorageFull',
  busy: 'photosErrBusy',
  rejected: 'photosErrRejected',
  unreadable: 'photosErrUnreadable',
  heic: 'photosErrHeic',
  changed: 'photosErrChanged',
  expired: 'photosErrExpired',
  offline: 'photosErrOffline',
  failed: 'photosErrFailed',
};
/** Fixed copy for any photo failure; an unknown error is the generic one. */
export function photoErrorCopy(error: unknown): CopyKey {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? (error as { code: unknown }).code
      : null;
  return typeof code === 'string' && code in ERROR
    ? ERROR[code as PhotoErrorCode]
    : 'photosErrFailed';
}
