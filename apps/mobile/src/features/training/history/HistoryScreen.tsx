import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { Chip, Choice, StatePanel } from '@/ui';
import { TrainFrame, syncOf } from '../parts/TrainFrame';
import { CalendarView } from './CalendarView';
import { FilterSheet } from './FilterSheet';
import {
  emptyFilter,
  completedSessions,
  filterOptions,
  filterSessions,
  isFiltered,
  type HistoryFilter,
} from './history-model';
import { SessionRow } from './SessionRow';

const activeCount = (f: HistoryFilter) =>
  (f.from || f.to ? 1 : 0) +
  (f.dayIds.length ? 1 : 0) +
  (f.exerciseIds.length ? 1 : 0) +
  (f.muscles.length ? 1 : 0);

/** F-01 History, with F-02 filters and F-07 calendar: completed workouts newest first, from the member's own data (PRD 8.1). */
export function HistoryScreen() {
  const { data, operations } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const done = useMemo(() => completedSessions(data.sessions), [data.sessions]);
  const [filter, setFilter] = useState<HistoryFilter>(emptyFilter);
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [sheet, setSheet] = useState(false);
  const [month, setMonth] = useState(() =>
    (done[0]?.localDate ?? new Date().toISOString().slice(0, 10)).slice(0, 7),
  );
  const shown = filterSessions(done, filter);
  const open = (id: string) => router.push({ pathname: '/session/[id]', params: { id } });
  return (
    <TrainFrame
      title={t('workoutHistory')}
      action={t('trainPreviousWorkout')}
      onAction={() => router.push('/previous')}
    >
      {done.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t('noHistory')}
          body={t('noHistoryBody')}
          action={{
            label: t('trainHistoryEmptyAction'),
            onPress: () => router.push('/workout-start'),
          }}
        />
      ) : (
        <>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: theme.spacing.sm,
              alignItems: 'center',
            }}
          >
            <Choice
              label={t('trainHistoryList')}
              selected={view === 'list'}
              onPress={() => setView('list')}
            />
            <Choice
              label={t('trainHistoryCalendar')}
              selected={view === 'calendar'}
              onPress={() => setView('calendar')}
            />
            <Chip
              label={
                isFiltered(filter)
                  ? tf('trainFiltersActive', { count: activeCount(filter) })
                  : t('trainFilters')
              }
              tone={isFiltered(filter) ? 'accent' : 'neutral'}
              onPress={() => setSheet(true)}
            />
          </View>
          {view === 'calendar' ? (
            <CalendarView
              sessions={shown}
              month={month}
              onMonth={setMonth}
              onDay={(date) => {
                setFilter({ ...emptyFilter, from: date, to: date });
                setView('list');
              }}
            />
          ) : shown.length === 0 ? (
            <StatePanel
              kind="filteredEmpty"
              title={t('trainFilteredEmptyTitle')}
              body={t('trainFilteredEmptyBody')}
              action={{ label: t('trainFilterClear'), onPress: () => setFilter(emptyFilter) }}
            />
          ) : (
            shown.map((s) => (
              <SessionRow
                key={s.id}
                session={s}
                sync={syncOf(operations, s.id)}
                onPress={() => open(s.id)}
              />
            ))
          )}
        </>
      )}
      <FilterSheet
        key={sheet ? 'open' : 'closed'}
        visible={sheet}
        filter={filter}
        options={filterOptions(done)}
        oldest={done.at(-1)?.localDate ?? ''}
        newest={done[0]?.localDate ?? ''}
        onApply={(next) => {
          setFilter(next);
          setSheet(false);
        }}
        onDismiss={() => setSheet(false)}
      />
    </TrainFrame>
  );
}
