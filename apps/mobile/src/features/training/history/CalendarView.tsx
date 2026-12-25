import { Pressable, View } from 'react-native';
import type { WorkoutSession } from '@fitlog/domain';
import { formatCount, formatDate, formatNumber, t, tf, weekdayName } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { monthGrid, shiftMonth } from './history-model';

const MONDAY = '2026-11-30';
const monthTitle = (month: string) => formatDate(`${month}-01`, 'long').replace(/^\d+\s+/, '');

/** One month back or on: an arrow named for the screen reader, so the month's name keeps the middle of a narrow phone. */
function MonthStep({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: theme.dimensions.touchTarget,
        height: theme.dimensions.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: theme.radius.full,
        backgroundColor: pressed ? theme.colors.surfaceHighest : theme.colors.surfaceHigh,
      })}
    >
      <Icon name={icon} role="onSurface" />
    </Pressable>
  );
}

/** F-07: a month of workouts. A day with workouts is a button that opens the list for that day. */
export function CalendarView({
  sessions,
  month,
  onMonth,
  onDay,
}: {
  sessions: readonly WorkoutSession[];
  month: string;
  onMonth: (month: string) => void;
  onDay: (date: string) => void;
}) {
  const { theme } = useTheme();
  const grid = monthGrid(sessions, month);
  const cell = {
    flex: 1,
    aspectRatio: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <MonthStep
          icon="arrow_back"
          label={t('trainCalendarPrev')}
          onPress={() => onMonth(shiftMonth(month, -1))}
        />
        <AppText
          variant="titleMedium"
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={{ flex: 1, textAlign: 'center' }}
        >
          {monthTitle(month)}
        </AppText>
        <MonthStep
          icon="arrow_forward"
          label={t('trainCalendarNext')}
          onPress={() => onMonth(shiftMonth(month, 1))}
        />
      </View>
      <View
        style={{ flexDirection: 'row' }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: 7 }, (_, i) => {
          const date = new Date(Date.parse(`${MONDAY}T00:00:00Z`) + i * 86_400_000)
            .toISOString()
            .slice(0, 10);
          return (
            <View key={date} style={cell}>
              <AppText variant="caption" tone="muted">
                {weekdayName(date, 'narrow')}
              </AppText>
            </View>
          );
        })}
      </View>
      {grid.map((week) => (
        <View key={week[0]!.date} style={{ flexDirection: 'row', gap: theme.spacing.xs }}>
          {week.map((day) => {
            const has = day.sessions > 0;
            const label = has
              ? tf('trainCalendarDay', {
                  date: formatDate(day.date),
                  count: formatCount('sessionCount', day.sessions),
                })
              : tf('trainCalendarNone', { date: formatDate(day.date) });
            return (
              <Pressable
                key={day.date}
                accessibilityRole={has ? 'button' : 'text'}
                accessibilityLabel={label}
                disabled={!has}
                onPress={() => onDay(day.date)}
                style={{
                  ...cell,
                  borderRadius: theme.radius.full,
                  backgroundColor: has ? theme.colors.primaryContainer : 'transparent',
                  opacity: day.inMonth ? 1 : 0.4,
                }}
              >
                <AppText
                  variant="bodyMedium"
                  style={{ color: has ? theme.colors.onPrimaryContainer : theme.colors.onSurface }}
                >
                  {formatNumber(Number(day.date.slice(8)))}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
