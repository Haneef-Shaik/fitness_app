import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { GymAuthority } from '@/data/gym-outbox';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import { AppButton, Banner, Field, Icon, ListRow, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import type { StaffRole } from '@/shell/workspace';
import { isCurrentRead, type RosterEntry } from '../roster/roster-policy';
import { loadRoster } from '../roster/roster-store';
import { useRoster } from '../roster/use-roster';
import { isConnectionProblem } from '../screens/command-error';
import { useRegister } from '../screens/use-register';
import { registerStatusWords } from './register-words';

const PAGE = 30;
const SETTLE_MS = 250;
/** How old the saved list may be before this screen downloads it again: marks come minutes apart, and it is the whole gym. */
const SAVED_LIST_MAX_AGE_MS = 60 * 60_000;

export interface PickedMember {
  readonly id: string;
  readonly name: string;
  readonly source: GymAuthority['source'];
}
interface PickerProps {
  readonly onPick: (member: PickedMember) => void;
  /** Words at the end of a row whose job is already done; such a row is not a button. */
  readonly doneWords?: (memberId: string) => string | null;
}
type PickerRow = Pick<RosterEntry, 'id' | 'name' | 'number' | 'status' | 'validThrough'>;

/**
 * Finds a member by a few letters of the name, the phone or the number. It asks the gym's own list, so nothing has to be
 * downloaded first; without a connection it falls back to the list saved on this phone, under that list's own rules (PRD 20.1.1:
 * names stay readable, and nothing is recorded from a list more than 24 hours old).
 */
export function MemberPicker({ onPick, doneWords }: PickerProps) {
  const { gym, role } = useGym();
  const { theme } = useTheme();
  // A list saved for offline use is kept up to date from here, where it will be needed; none is saved unless staff asked for it.
  useRoster(gym.id, role as StaffRole, SAVED_LIST_MAX_AGE_MS);
  const [search, setSearch] = useState('');
  const [settled, setSettled] = useState('');
  const [reread, setReread] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(search), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [search]);
  const q = settled.trim().slice(0, 100);
  const register = useRegister(
    gym.id,
    useMemo(() => ({ limit: PAGE, archived: 'active' as const, ...(q === '' ? {} : { q }) }), [q]),
  );
  // Members already on show stay: it is only the next page that could not be read.
  const offline =
    register.state.status !== 'ready' &&
    register.rows.length === 0 &&
    isConnectionProblem(register.lastError);
  const loading = register.state.status === 'loading' && !offline;
  const rows = loading ? register.lastRows : register.rows;
  const pickSaved = (row: PickerRow) => onPick({ id: row.id, name: row.name, source: 'roster' });
  const pick = (row: PickerRow) => {
    // A screen left open since yesterday is an old list too: read it again before anything is recorded from it.
    const current = isCurrentRead(register.readAt, Date.now());
    setReread(!current);
    if (current) onPick({ id: row.id, name: row.name, source: 'server' });
    else register.reload();
  };

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <Field
        label={t('searchMembers')}
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        autoCorrect={false}
        leading={<Icon name="search" role="onSurfaceVariant" size={theme.dimensions.icon} />}
      />
      {offline && (
        <SavedList
          search={search}
          retry={register.reload}
          onPick={pickSaved}
          doneWords={doneWords}
        />
      )}
      {register.state.status === 'failed' && !offline && (
        <ErrorState
          referenceId={register.state.referenceId}
          error={register.state.error}
          onRetry={register.reload}
        />
      )}
      {reread && register.state.status === 'ready' && (
        <Banner kind="info" message={t('deskListReread')} />
      )}
      {loading && rows.length === 0 && <StatePanel kind="loading" title={t('loadingData')} />}
      {register.state.status === 'ready' && rows.length === 0 && (
        <StatePanel
          kind={q === '' ? 'empty' : 'filteredEmpty'}
          title={t(q === '' ? 'noMembers' : 'ownMembersEmptyFiltered')}
        />
      )}
      <Rows rows={rows} onPick={pick} doneWords={doneWords} />
      {register.hasMore && (
        <AppButton
          label={t('ownLoadMore')}
          variant="outline"
          loading={register.loadingMore}
          onPress={register.loadMore}
        />
      )}
    </View>
  );
}

function Rows(props: {
  readonly rows: readonly PickerRow[];
  readonly onPick: ((row: PickerRow) => void) | null;
  readonly doneWords: PickerProps['doneWords'];
}) {
  const { rows, onPick, doneWords } = props;
  return rows.map((row) => {
    const done = doneWords?.(row.id) ?? null;
    return (
      <ListRow
        key={row.id}
        title={`${row.name} · #${row.number}`}
        supporting={registerStatusWords(row)}
        {...(done === null ? {} : { trailingText: done })}
        {...(done === null && onPick !== null ? { onPress: () => onPick(row) } : {})}
      />
    );
  });
}

/** The names on this phone, searched the way the gym's own list is, except by phone: the saved list holds none. */
function SavedList(props: {
  readonly search: string;
  readonly retry: () => void;
  readonly onPick: (row: PickerRow) => void;
  readonly doneWords: PickerProps['doneWords'];
}) {
  const { gym } = useGym();
  const { store, profile } = useMember();
  const [now] = useState(() => Date.now());
  const { roster, freshness } = loadRoster(store, { userId: profile.id, gymId: gym.id }, now);
  const needle = props.search.trim().toLowerCase();
  const rows = (roster?.rows ?? []).filter(
    (row) =>
      !row.archived &&
      (needle === '' || row.name.toLowerCase().includes(needle) || String(row.number) === needle),
  );
  const fresh = roster !== null && freshness === 'fresh';
  return (
    <>
      <Banner
        kind={roster !== null && !fresh ? 'warning' : 'offline'}
        message={t(
          roster === null ? 'deskOfflineNoList' : fresh ? 'deskOfflineList' : 'visitMarkStale',
        )}
        actionLabel={t('tryAgain')}
        onAction={props.retry}
      />
      {roster !== null && rows.length === 0 && (
        <StatePanel kind="filteredEmpty" title={t('visitMarkNone')} />
      )}
      <Rows
        rows={rows.slice(0, PAGE)}
        onPick={fresh ? props.onPick : null}
        doneWords={props.doneWords}
      />
    </>
  );
}
