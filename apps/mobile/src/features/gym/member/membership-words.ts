import { formatDate, t, tf } from '@/lib/i18n';
import type { MembershipNow } from './member-state';

/** What a member holds today, as staff read it. */
export function membershipWords(now: MembershipNow): string {
  switch (now.kind) {
    case 'paused':
      return tf('deskPausedUntil', { date: formatDate(now.until) });
    case 'active':
      return tf('cardMembershipActive', { date: formatDate(now.validThrough) });
    case 'upcoming':
      return tf('cardMembershipUpcoming', { date: formatDate(now.startsOn) });
    case 'ended':
      return tf('cardMembershipEnded', { date: formatDate(now.validThrough) });
    case 'cancelled':
      return t('cardMembershipCancelled');
    case 'none':
      return t('deskNoMembership');
  }
}
