import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { Programme } from '@fitlog/domain';
import { formatCount, formatDate, t, weekdayName, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import type { WeekRow, WeekState } from '@/features/training/schedule/plan-week';

/** What a state is called; a workout still to do says how much is in it instead, and a free day depends on the date. */
const WORDS: Partial<Record<WeekState, CopyKey>> = {
  done: 'weekDone',
  active: 'weekActive',
  missed: 'weekMissed',
  extra: 'weekExtra',
  moved: 'weekMoved',
};
const ICONS: Partial<Record<WeekState, IconName>> = {
  done: 'check',
  extra: 'check',
  moved: 'check',
  active: 'play_arrow',
  missed: 'close',
};

function statusOf(row: WeekRow, today: string): string {
  if (row.state === 'free') return t(row.date < today ? 'weekNothing' : 'todayRest');
  const words = WORDS[row.state];
  return words ? t(words) : formatCount('exerciseCount', row.exercises);
}

/** This week's days with the plan's workouts on them, ticked as they are done. Each workout opens where it leads. */
export function WeekChecklist({
  plan,
  rows,
  today,
}: {
  plan: Programme;
  rows: readonly WeekRow[];
  today: string;
}) {
  return (
    <View>
      {rows.map((row, i) => (
        <DayRow
          key={row.key}
          plan={plan}
          row={row}
          today={today}
          first={rows[i - 1]?.date !== row.date}
        />
      ))}
    </View>
  );
}

function useOpenRow(plan: Programme) {
  const router = useRouter();
  return (row: WeekRow) => {
    if (row.state === 'active' && row.sessionId)
      return router.push({ pathname: '/workout/[id]', params: { id: row.sessionId } });
    if (row.sessionId)
      return router.push({ pathname: '/session/[id]', params: { id: row.sessionId } });
    if (row.occurrenceId && (row.state === 'due' || row.state === 'missed'))
      return router.push({
        pathname: '/workout-start',
        params: { occurrenceId: row.occurrenceId },
      });
    return router.push({ pathname: '/programme/[id]', params: { id: plan.id } });
  };
}

function DayRow({
  plan,
  row,
  today,
  first,
}: {
  plan: Programme;
  row: WeekRow;
  today: string;
  /** The first line of its date: a second workout that day does not repeat the weekday. */
  first: boolean;
}) {
  const { theme } = useTheme();
  const open = useOpenRow(plan);
  const free = row.state === 'free';
  const name = free ? '' : row.name || t('relinkRemovedDay');
  const status = statusOf(row, today);
  const isToday = row.date === today;
  const label = [formatDate(row.date, 'weekdayDayMonth'), name, status].filter(Boolean).join(', ');
  const layout = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.spacing.md,
    minHeight: free ? theme.dimensions.dayMarker : theme.dimensions.buttonHeight,
  };
  const body = (
    <>
      <AppText
        variant="label"
        tone={isToday ? 'accent' : 'muted'}
        style={{ minWidth: theme.dimensions.dayMarker }}
      >
        {first ? weekdayName(row.date, 'short') : ''}
      </AppText>
      <DayMark state={row.state} />
      <View style={{ flex: 1 }}>
        {!free && <AppText variant="titleSmall">{name}</AppText>}
        <AppText variant="bodyMedium" tone="muted">
          {status}
        </AppText>
      </View>
    </>
  );
  if (free)
    return (
      <View testID={`week-${row.date}`} accessible accessibilityLabel={label} style={layout}>
        {body}
      </View>
    );
  return (
    <Pressable
      testID={`week-${row.date}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => open(row)}
      style={layout}
    >
      {body}
      <Icon name="chevron_right" role="onSurfaceVariant" />
    </Pressable>
  );
}

/** The box of the checklist: filled and ticked when done, ringed when it is today's, open when it is still to come. */
function DayMark({ state }: { state: WeekState }) {
  const { theme } = useTheme();
  const { colors, dimensions } = theme;
  const icon = ICONS[state];
  const ticked = state === 'done' || state === 'extra' || state === 'moved';
  const current = state === 'due' || state === 'active';
  const side = dimensions.chipHeight;
  return (
    <View
      style={{
        width: side,
        height: side,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        ...(ticked
          ? { backgroundColor: colors.primaryContainer }
          : state === 'free'
            ? {}
            : {
                borderWidth: dimensions.focusRing,
                borderColor: current ? colors.primary : colors.outline,
              }),
      }}
    >
      {icon && (
        <Icon
          name={icon}
          size={dimensions.iconSmall}
          role={ticked ? 'onPrimaryContainer' : 'onSurfaceVariant'}
        />
      )}
    </View>
  );
}
