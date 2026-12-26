import { useLocalSearchParams, useRouter } from 'expo-router';
import type { GymAccount } from '@/data/gym-api';
import { t } from '@/lib/i18n';
import { AppText, Banner, Header, Screen } from '@/ui';
import { PauseCard } from './freeze/PauseCard';
import { PauseForm } from './freeze/PauseForm';
import { PauseOutcomeScreen, PauseReviewScreen } from './freeze/PauseReview';
import { usePauses } from './freeze/use-pauses';
import { useGym } from './GymProvider';
import { useGymAccount } from './hooks';
import { AccountPending } from './member/AccountPending';

/**
 * Pausing a membership: what has been asked for, first, because that is what someone is waiting on; then a new request. An owner
 * or manager sees every date a decision would move before agreeing to it.
 */
export function FreezeScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { account, failure, reload, refresh } = useGymAccount(memberId);
  if (!account) return <AccountPending title={t('freezes')} failure={failure} reload={reload} />;
  return <PauseList account={account} refresh={refresh} />;
}

function PauseList(props: {
  readonly account: GymAccount;
  readonly refresh: () => Promise<GymAccount>;
}) {
  const { account, refresh } = props;
  const { membershipId = '' } = useLocalSearchParams<{ membershipId?: string }>();
  const { gym } = useGym();
  const router = useRouter();
  const { member } = account;
  const pauses = usePauses({ gymId: gym.id, memberId: member.id, refresh });
  if (pauses.outcome)
    return (
      <PauseOutcomeScreen
        outcome={pauses.outcome}
        onDone={() =>
          router.replace({
            pathname: '/gym/[gymId]/member',
            params: { gymId: gym.id, memberId: member.id },
          })
        }
      />
    );
  if (pauses.review) return <PauseReviewScreen review={pauses.review} pauses={pauses} />;
  return (
    <Screen>
      <Header title={t('freezes')} back />
      <AppText tone="muted">{`${member.name} · #${member.number}`}</AppText>
      {pauses.problem && <Banner kind="error" message={t(pauses.problem)} />}
      {account.freezes.length === 0 && <AppText tone="muted">{t('noFreezes')}</AppText>}
      {account.freezes.map((freeze) => (
        <PauseCard key={freeze.id} freeze={freeze} pauses={pauses} />
      ))}
      <PauseForm account={account} membershipId={membershipId} pauses={pauses} />
    </Screen>
  );
}
