import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { GymRegisterPage } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import { AppButton, Choice, Header, ListRow, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { inr } from '../hooks';
import { useGymOpen } from '../use-gym-open';
import { useRegister } from './use-register';

type Due = 'any' | 'overdue';

const lateWords = (row: GymRegisterPage['rows'][number]): string => {
  if (row.overdueAmountPaise <= 0) return t('deskDueLater');
  return row.overdueAmountPaise >= row.dueAmountPaise
    ? t('ownDueAll')
    : tf('ownDuePart', { overdue: inr(row.overdueAmountPaise) });
};

/**
 * O-11: everyone who owes money, so the list adds up to the total that opened it, and one tap to the overdue ones alone.
 * Owner and manager only (route action `report.view`).
 */
export function DuesScreen() {
  const { gym } = useGym();
  const { theme } = useTheme();
  const open = useGymOpen();
  const [due, setDue] = useState<Due>('any');
  const register = useRegister(
    gym.id,
    useMemo(() => ({ due, archived: 'active' as const, limit: 50 }), [due]),
  );
  return (
    <Screen>
      <Header title={t('ownDuesTitle')} back />
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Choice
          label={t('ownMembersFilterAll')}
          selected={due === 'any'}
          onPress={() => setDue('any')}
        />
        <Choice
          label={t('ownMembersFilterDue')}
          selected={due === 'overdue'}
          onPress={() => setDue('overdue')}
        />
      </View>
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
        <StatePanel kind="empty" title={t(due === 'any' ? 'deskDuesNone' : 'ownDuesEmpty')} />
      )}
      {register.rows.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          {register.rows.map((row) => (
            <ListRow
              key={row.id}
              title={`${row.name} · #${row.number}`}
              supporting={lateWords(row)}
              figure={inr(row.dueAmountPaise)}
              onPress={() => open.member(row.id)}
            />
          ))}
        </View>
      )}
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
