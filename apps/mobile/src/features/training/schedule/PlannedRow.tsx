import { View } from 'react-native';
import { effectiveStatus, type Occurrence, type WorkoutSession } from '@fitlog/domain';
import { formatDate, t, tf, weekdayName } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip } from '@/ui';

export interface PlannedRowProps {
  occurrence: Occurrence;
  dayName: string;
  /** Named only when more than one plan is on the calendar. */
  planName: string;
  session: WorkoutSession | undefined;
  today: string;
  sharesDate: boolean;
  moveDisabled: boolean;
  onStart?: () => void;
  onMove?: () => void;
}

/**
 * One workout on the calendar in a line: its day, its name and Move. What became of it, and what is unusual about it, follow
 * on a second line only when there is something to say. Today's workout has the loud Start.
 */
export function PlannedRow({
  occurrence: o,
  dayName,
  planName,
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
  const done = status === 'completed';
  const late = onStart !== undefined && !isToday;
  const spoken = (action: string) =>
    tf('trainRowAction', { name: tf('loggerPair', { first: dayName, second: date }), action });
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
          <AppText variant="titleSmall">
            {planName ? tf('trainSchedFor', { programme: planName, day: dayName }) : dayName}
          </AppText>
          <AppText variant="label" tone={isToday ? 'accent' : 'muted'}>
            {isToday
              ? t('today')
              : tf('trainSchedDate', {
                  weekday: weekdayName(o.date, 'short'),
                  date: formatDate(o.date, 'dayMonth'),
                })}
          </AppText>
        </View>
        {late && (
          <Chip
            label={t('trainSchedStart')}
            accessibilityLabel={spoken(t('trainSchedStart'))}
            icon="play_arrow"
            onPress={onStart}
          />
        )}
        {onMove && (
          <Chip
            label={t('trainSchedMove')}
            accessibilityLabel={spoken(t('trainSchedMove'))}
            tone="neutral"
            disabled={moveDisabled}
            onPress={onMove}
          />
        )}
      </View>
      {(done || status === 'missed' || sharesDate || o.originalDate) && (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: theme.spacing.sm,
            paddingBottom: theme.spacing.sm,
          }}
        >
          {done && (
            <Chip
              label={t(session && session.localDate > o.date ? 'trainSessionLate' : 'completed')}
              tone="accent"
              icon="check"
            />
          )}
          {status === 'missed' && <Chip label={t('trainSchedMissed')} tone="streak" />}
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
