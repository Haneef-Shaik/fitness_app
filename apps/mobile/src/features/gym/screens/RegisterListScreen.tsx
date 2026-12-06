import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { GymRegisterQuery } from '@fitlog/domain';
import { formatDate, formatMoney, t, tf } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Choice, Field, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { useRegister } from './use-register';

type Filter = 'all' | 'overdue' | 'archived';

/** The query for a search and a filter. Archived members are never mixed into the active register. */
export function registerQuery(search: string, filter: Filter): GymRegisterQuery {
  const q = search.trim().slice(0, 100);
  return {
    limit: 50,
    archived: filter === 'archived' ? 'archived' : 'active',
    ...(filter === 'overdue' ? { due: 'overdue' as const } : {}),
    ...(q === '' ? {} : { q }),
  };
}

/**
 * O-03: the register. It reads `gym_register_v1` (no staff notes, no account IDs), searches by name, phone or
 * number, filters overdue or archived members, and pages by cursor. Dues amounts show for roles that may see money.
 */
export function RegisterListScreen() {
  const { gym, can } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const register = useRegister(
    gym.id,
    useMemo(() => registerQuery(query, filter), [query, filter]),
  );
  const filtered = query.trim() !== '' || filter !== 'all';
  const showMoney = can('report.view');
  const open = (memberId: string) =>
    router.push({ pathname: '/gym/[gymId]/member', params: { gymId: gym.id, memberId } });

  return (
    <Screen>
      <Header
        title={t('members')}
        {...(can('member.create')
          ? {
              action: t('addMember'),
              onAction: () =>
                router.push({
                  pathname: '/gym/[gymId]/member-edit',
                  params: { gymId: gym.id, memberId: 'new' },
                }),
            }
          : {})}
      />
      {can('member.import') && (
        <AppButton
          label={t('ownMembersImport')}
          variant="secondary"
          onPress={() =>
            router.push({ pathname: '/gym/[gymId]/import', params: { gymId: gym.id } })
          }
        />
      )}
      <Field label={t('searchMembers')} value={search} onChangeText={setSearch} />
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
        <Choice
          label={t('ownMembersFilterAll')}
          selected={filter === 'all'}
          onPress={() => setFilter('all')}
        />
        {showMoney && (
          <Choice
            label={t('ownMembersFilterDue')}
            selected={filter === 'overdue'}
            onPress={() => setFilter('overdue')}
          />
        )}
        <Choice
          label={t('archivedRegister')}
          selected={filter === 'archived'}
          onPress={() => setFilter('archived')}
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
        <StatePanel
          kind={filtered ? 'filteredEmpty' : 'empty'}
          title={t(filtered ? 'ownMembersEmptyFiltered' : 'noMembers')}
        />
      )}
      {register.rows.map((row) => (
        <Pressable key={row.id} accessibilityRole="button" onPress={() => open(row.id)}>
          <Card>
            <AppText variant="title">{row.name}</AppText>
            <AppText tone="muted">{`#${row.number} · ${row.phone ?? t(row.ageStatus === 'adult' ? 'adult' : 'unknown')}`}</AppText>
            {row.validThrough && (
              <AppText variant="caption" tone="muted">
                {tf('ownValidThrough', { date: formatDate(row.validThrough) })}
              </AppText>
            )}
            {showMoney && row.dueAmountPaise > 0 && (
              <AppText tone="error">{`${t('dues')}: ${formatMoney(row.dueAmountPaise)}`}</AppText>
            )}
            {row.pendingRequest && <Chip label={t('ownMembersPending')} tone="streak" />}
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
