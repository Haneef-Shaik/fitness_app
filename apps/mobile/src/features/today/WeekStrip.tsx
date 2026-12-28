import { Pressable, View } from 'react-native';
import { formatDate, formatNumber, t, weekdayName, type CopyKey } from '@/lib/i18n';
import type { WeekDay, WeekState } from '@/features/training/schedule/plan-week';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';

const SPOKEN: Readonly<Record<Exclude<WeekState, 'free'>, CopyKey>> = {
  done: 'dayDone',
  moved: 'dayDone',
  extra: 'dayDone',
  active: 'dayActive',
  due: 'dayWorkout',
  upcoming: 'dayWorkout',
  missed: 'dayMissed',
};
const isDone = (state: WeekState) => state === 'done' || state === 'moved' || state === 'extra';

/** What a day with no workout is called: rest only when a plan leaves it free. */
export function freeText(date: string, today: string, planned: boolean): string {
  if (date < today) return t('dayNothing');
  return t(planned ? 'todayRest' : 'dayOpen');
}

/** The day in words: its date, what it trains and how it stands. */
function spoken(day: WeekDay, today: string, planned: boolean): string {
  const parts = day.rows.flatMap((r) => {
    if (r.state === 'free') return [freeText(day.date, today, planned)];
    // A missed day that has left the plan cannot be done any more, so nothing says it can.
    if (!r.title && r.state === 'missed') return [t('relinkRemovedDay')];
    return [r.title || t('relinkRemovedDay'), t(SPOKEN[r.state])];
  });
  return [formatDate(day.date, 'weekdayDayMonth'), ...parts].join(', ');
}

/**
 * The week in one row, Monday first: a tick for a day done, a ring for a workout to do, a plain number for a free day. A press
 * shows that day in the card below; a missed day is only a ring, since it can still be done.
 */
export function WeekStrip({
  days,
  today,
  picked,
  planned,
  onPick,
}: {
  days: readonly WeekDay[];
  today: string;
  /** The day shown below. */
  picked: string;
  /** Whether a plan is followed, so that an empty day is rest. */
  planned: boolean;
  onPick: (date: string) => void;
}) {
  const { theme } = useTheme();
  const { colors, spacing, radius, dimensions } = theme;
  return (
    // The row reaches a little past the column, so each of the seven is a full touch target on a 360 dp phone.
    <View style={{ flexDirection: 'row', marginHorizontal: -spacing.xs }}>
      {days.map((day) => {
        const selected = day.date === picked;
        return (
          <Pressable
            key={day.date}
            testID={`week-${day.date}`}
            accessibilityRole="button"
            accessibilityLabel={spoken(day, today, planned)}
            accessibilityState={{ selected }}
            onPress={() => onPick(day.date)}
            style={{
              flex: 1,
              minHeight: dimensions.touchTarget,
              alignItems: 'center',
              gap: spacing.xs,
              paddingVertical: spacing.sm,
              borderRadius: radius.list,
              backgroundColor: selected ? colors.surfaceHighest : undefined,
            }}
          >
            <AppText
              variant="labelMedium"
              tone={day.date === today ? 'accent' : selected ? 'default' : 'muted'}
            >
              {weekdayName(day.date, 'narrow')}
            </AppText>
            <DayMark day={day} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** The box of the checklist. The tick and the ring carry the meaning; colour only repeats it. */
function DayMark({ day }: { day: WeekDay }) {
  const { theme } = useTheme();
  const { colors, radius, dimensions } = theme;
  const { state, date } = day;
  const done = isDone(state);
  return (
    <View
      style={{
        minWidth: dimensions.dayMarker,
        minHeight: dimensions.dayMarker,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: dimensions.focusRing,
        borderColor: done
          ? colors.primaryContainer
          : state === 'free'
            ? 'transparent'
            : state === 'due' || state === 'active'
              ? colors.primary
              : colors.outline,
        ...(done ? { backgroundColor: colors.primaryContainer } : {}),
      }}
    >
      {done || state === 'active' ? (
        <Icon
          name={done ? 'check' : 'play_arrow'}
          size={dimensions.iconSmall}
          role={done ? 'onPrimaryContainer' : 'primary'}
        />
      ) : (
        <AppText variant="labelLarge" tone={state === 'free' ? 'muted' : 'default'}>
          {formatNumber(Number(date.slice(-2)))}
        </AppText>
      )}
    </View>
  );
}
