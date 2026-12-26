import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { GymRegisterPage, GymRegisterQuery } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import { AppButton, Choice, Field, Header, Icon, ListRow, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { inr } from '../hooks';
import { registerStatusWords } from '../member/register-words';
import { useGymOpen } from '../use-gym-open';
import { useRegister } from './use-register';

type Filter = 'all' | 'overdue' | 'archived';
type Row = GymRegisterPage['rows'][number];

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

/** The membership first, then what is owed or waiting: what someone at the desk looks a member up for. */
const rowWords = (row: Row, showMoney: boolean): string =>
  [
    registerStatusWords(row),
    ...(showMoney && row.dueAmountPaise > 0
      ? [tf('deskOwes', { amount: inr(row.dueAmountPaise) })]
      : []),
    ...(row.pendingRequest ? [t('ownMembersPending')] : []),
  ].join(' · ');

/** A gym's first member is typed, or a list it already has is brought in. Both ways are offered while there is nobody. */
function NoMembersYet() {
  const { can } = useGym();
  const open = useGymOpen();
  return (
    <>
      <StatePanel
        kind="empty"
        title={t('noMembers')}
        body={t('deskMembersEmptyBody')}
        {...(can('member.create')
          ? { action: { label: t('addMember'), onPress: open.newMember } }
          : {})}
      />
      {can('member.import') && (
        <AppButton
          label={t('deskImportInstead')}
          variant="secondary"
          onPress={() => open.screen('import')}
        />
      )}
    </>
  );
}

/**
 * O-03: the register. It reads `gym_register_v1` (no staff notes, no account IDs), searches by name, phone or
 * number, filters overdue or archived members, and pages by cursor. Dues amounts show for roles that may see money.
 */
export function RegisterListScreen() {
  const { gym, can } = useGym();
  const open = useGymOpen();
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
  const empty = register.state.status === 'ready' && register.rows.length === 0;

  return (
    <Screen>
      <Header
        title={t('members')}
        {...(can('member.create') ? { action: t('addMember'), onAction: open.newMember } : {})}
      />
      <Field
        label={t('searchMembers')}
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        autoCorrect={false}
        leading={<Icon name="search" role="onSurfaceVariant" size={theme.dimensions.icon} />}
      />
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
      {empty && !filtered && <NoMembersYet />}
      {empty && filtered && (
        <StatePanel
          kind="filteredEmpty"
          title={t('ownMembersEmptyFiltered')}
          action={{
            label: t('deskShowMembers'),
            onPress: () => {
              setSearch('');
              setQuery('');
              setFilter('all');
            },
          }}
        />
      )}
      {register.rows.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          {register.rows.map((row) => (
            <ListRow
              key={row.id}
              title={row.name}
              supporting={rowWords(row, showMoney)}
              trailingText={`#${row.number}`}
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
