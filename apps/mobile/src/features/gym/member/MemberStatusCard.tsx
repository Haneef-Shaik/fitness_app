import type { GymAccount } from '@/data/gym-api';
import { formatDate, t, tf } from '@/lib/i18n';
import { AppText, Card } from '@/ui';
import { gymAccountBalance, inr } from '../hooks';
import type { MembershipNow } from './member-state';
import { membershipWords } from './membership-words';

/** The answer to why this page was opened: is the membership on, what is owed, and are they here. */
export function MemberStatusCard(props: {
  readonly account: GymAccount;
  readonly now: MembershipNow;
  readonly hereToday: boolean;
}) {
  const { account, now, hereToday } = props;
  const balance = gymAccountBalance(account);
  const last = account.visits[0];
  return (
    <Card tone="tonal" radius="hero">
      {account.member.archived && <AppText variant="label">{t('deskArchivedNote')}</AppText>}
      <AppText variant="headlineSmall">{membershipWords(now)}</AppText>
      {'planName' in now && now.planName !== null && <AppText>{now.planName}</AppText>}
      <AppText variant="label">{t('dues')}</AppText>
      <AppText variant={balance.due > 0 ? 'number' : 'titleLarge'}>
        {balance.due > 0 ? inr(balance.due) : t('cardNothingDue')}
      </AppText>
      {balance.credit > 0 && (
        <AppText>{tf('deskCreditLine', { amount: inr(balance.credit) })}</AppText>
      )}
      {account.creditLabel === 'pending_membership_approval' && (
        <AppText>{t('ownCreditPending')}</AppText>
      )}
      <AppText>
        {hereToday
          ? t('deskHereToday')
          : last
            ? tf('deskLastVisit', { date: formatDate(last.local_date) })
            : t('deskNoVisit')}
      </AppText>
    </Card>
  );
}
