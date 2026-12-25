import type { GymRegisterPage } from '@fitlog/domain';
import { formatDate, t, tf } from '@/lib/i18n';

type Row = Pick<GymRegisterPage['rows'][number], 'status' | 'validThrough'>;

/** A member's membership in a few words, for a row in a list. */
export function registerStatusWords(row: Row): string {
  switch (row.status) {
    case 'active':
      return row.validThrough
        ? tf('cardMembershipActive', { date: formatDate(row.validThrough) })
        : t('active');
    case 'frozen':
      return t('deskPaused');
    case 'scheduled':
      return t('deskScheduled');
    case 'lapsed':
      return row.validThrough
        ? tf('cardMembershipEnded', { date: formatDate(row.validThrough) })
        : t('deskNoMembership');
    case 'cancelled':
      return t('cardMembershipCancelled');
    case 'none':
      return t('deskNoMembership');
  }
}
