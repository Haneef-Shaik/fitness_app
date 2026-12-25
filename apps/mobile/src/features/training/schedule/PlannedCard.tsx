import { View } from 'react-native';
import { effectiveStatus, type Occurrence, type WorkoutSession } from '@fitlog/domain';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip } from '@/ui';

/** One workout on the calendar: its day, what became of it, and what can still be done about it. */
export function PlannedCard({
  occurrence: o,
  dayName,
  planName,
  session,
  today,
  sharesDate,
  moveDisabled,
  onStart,
  onMove,
}: {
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
}) {
  const { theme } = useTheme();
  const status = effectiveStatus(o, today);
  const date = formatDate(o.date, 'weekdayDayMonth');
  const done = status === 'completed';
  const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.spacing.sm };
  return (
    <Card tone={done ? 'tonal' : 'surface'}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <View style={{ flex: 1 }}>
          <AppText variant="label" tone={o.date === today ? 'accent' : 'muted'}>
            {o.date === today ? tf('trainStartToday', { date }) : date}
          </AppText>
          <AppText variant="titleMedium">
            {planName ? tf('trainSchedFor', { programme: planName, day: dayName }) : dayName}
          </AppText>
        </View>
        {onMove && (
          <Chip
            label={t('trainSchedMove')}
            accessibilityLabel={tf('trainRowAction', {
              name: tf('loggerPair', { first: dayName, second: date }),
              action: t('trainSchedMove'),
            })}
            tone="neutral"
            icon="calendar_month"
            disabled={moveDisabled}
            onPress={onMove}
          />
        )}
      </View>
      {(done || status === 'missed' || sharesDate || o.originalDate) && (
        <View style={row}>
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
      {onStart && (
        <AppButton
          label={t('trainSchedStart')}
          variant={o.date === today ? 'primary' : 'secondary'}
          icon="play_arrow"
          onPress={onStart}
        />
      )}
    </Card>
  );
}
