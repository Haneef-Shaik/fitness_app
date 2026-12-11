import type { ImageUsage, PhotoErrorCode, PhotoView, ProgressPhoto } from '@/data/photos';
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

const KB = 1_024;
const MB = 1_048_576;
const GB = 1_073_741_824;
/** Storage in the binary units phones show: "36.4 KB", "3 MB", "1.2 GB". */
export function storageText(bytes: number) {
  const [size, unit] = bytes >= GB ? [GB, 'GB'] : bytes >= MB ? [MB, 'MB'] : [KB, 'KB'];
  return `${formatNumber(bytes / size, { maximumFractionDigits: 1 })} ${unit}`;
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
