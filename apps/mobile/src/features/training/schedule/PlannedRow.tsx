import { View } from 'react-native';
import { effectiveStatus, type Occurrence, type WorkoutSession } from '@fitlog/domain';
import { formatDate, t, tf, weekdayName } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip } from '@/ui';
import { withName } from '../parts/DayWorkoutCard';

export interface PlannedRowProps {
  occurrence: Occurrence;
  /** What it trains, in plain words. */
  title: string;
  /** The plan's own name for the day, with the plan's when more than one is on the calendar. */
  name: string | null;
  session: WorkoutSession | undefined;
  today: string;
  sharesDate: boolean;
  moveDisabled: boolean;
  onStart?: () => void;
  onMove?: () => void;
}

/**
 * One workout on the calendar: what it trains, its day, and at the end of the line the tick or Move. A missed one, and what is
 * unusual about it, follow on a second line with what can be done. Today's workout has the loud Start.
 */
export function PlannedRow({
  occurrence: o,
  title,
  name,
  session,
  today,
  sharesDate,
  moveDisabled,
  onStart,
  onMove,
}: PlannedRowProps) {
  const { theme } = useTheme();
  const status = effectiveStatus(o, today);
  const date = formatDate(o.date, 'weekdayDayMonth');
  const isToday = o.date === today;
  // No year: the calendar reaches a month ahead and a week back.
  const shown = tf('trainSchedDate', {
    weekday: weekdayName(o.date, 'short'),
    date: formatDate(o.date, 'dayMonth'),
  });
  const done = status === 'completed';
  const missed = status === 'missed';
  const spoken = (action: string) =>
    tf('trainRowAction', { name: tf('loggerPair', { first: title, second: date }), action });
  const start = onStart && !isToday && (
    <Chip
      label={t('trainSchedStart')}
      accessibilityLabel={spoken(t('trainSchedStart'))}
      icon="play_arrow"
      onPress={onStart}
    />
  );
  const move = onMove && (
    <Chip
      label={t('trainSchedMove')}
      accessibilityLabel={spoken(t('trainSchedMove'))}
      tone="neutral"
      disabled={moveDisabled}
      onPress={onMove}
    />
  );
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.md,
          minHeight: theme.dimensions.touchTarget,
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="titleSmall">{title}</AppText>
          <AppText variant="label" tone={isToday ? 'accent' : 'muted'}>
            {withName(isToday ? t('today') : shown, name)}
          </AppText>
        </View>
        {done ? (
          <Chip
            label={t(session && session.localDate > o.date ? 'trainSessionLate' : 'completed')}
            tone="accent"
            icon="check"
          />
        ) : (
          !missed && move
        )}
      </View>
      {(missed || sharesDate || o.originalDate) && (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: theme.spacing.sm,
            paddingBottom: theme.spacing.sm,
          }}
        >
          {missed && <Chip label={t('trainSchedMissed')} tone="streak" />}
          {missed && start}
          {missed && move}
          {sharesDate && <Chip label={t('scheduleConflict')} tone="neutral" />}
          {o.originalDate && (
            <Chip
              label={tf('trainSchedMovedFrom', {
                date: formatDate(o.originalDate, 'weekdayDayMonth'),
              })}
              icon="calendar_month"
            />
          )}
        </View>
      )}
      {onStart && isToday && (
        <View style={{ paddingVertical: theme.spacing.sm }}>
          <AppButton label={t('trainSchedStart')} icon="play_arrow" onPress={onStart} />
        </View>
      )}
    </View>
  );
}
