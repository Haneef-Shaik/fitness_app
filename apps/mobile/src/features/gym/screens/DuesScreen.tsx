import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import { formatDate, formatMoney, t, tf } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { AppButton, AppText, Card, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { useRegister } from './use-register';

const QUERY = { due: 'overdue', archived: 'active', limit: 50 } as const;

/** O-11: members with money overdue, largest register pages first. Owner and manager only (route action `report.view`). */
export function DuesScreen() {
  const { gym } = useGym();
  const router = useRouter();
  const register = useRegister(gym.id, QUERY);
  return (
    <Screen>
      <Header title={t('ownDuesTitle')} back />
      {register.state.status === 'loading' && (
        <StatePanel kind="loading" title={t('loadingData')} />
      )}
      {register.state.status === 'failed' && (
        <ErrorState
          referenceId={register.state.referenceId}
          error={register.state.error}
          onRetry={register.reload}
        />
      )}
      {register.state.status === 'ready' && register.rows.length === 0 && (
        <StatePanel kind="empty" title={t('ownDuesEmpty')} />
      )}
      {register.rows.map((row) => (
        <Pressable
          key={row.id}
          accessibilityRole="button"
          onPress={() =>
            router.push({
              pathname: '/gym/[gymId]/member',
              params: { gymId: gym.id, memberId: row.id },
            })
          }
        >
          <Card>
            <AppText variant="title">{`${row.name} · #${row.number}`}</AppText>
            <AppText variant="number">{formatMoney(row.dueAmountPaise)}</AppText>
            <AppText tone="error">
              {row.overdueAmountPaise >= row.dueAmountPaise
                ? t('ownDueAll')
                : tf('ownDuePart', { overdue: formatMoney(row.overdueAmountPaise) })}
            </AppText>
            {row.validThrough && (
              <AppText tone="muted">
                {tf('ownValidThrough', { date: formatDate(row.validThrough) })}
              </AppText>
            )}
          </Card>
        </Pressable>
      ))}
      {register.hasMore && (
        <AppButton
          label={t('ownLoadMore')}
          variant="secondary"
          loading={register.loadingMore}
          onPress={register.loadMore}
        />
      )}
    </Screen>
  );
}
