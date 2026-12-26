import { Pressable, View } from 'react-native';
import { formatDate, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';
import { shiftDay } from './food-diary';
import { IconButton } from './IconButton';

/** The diary's day in one row: back a day, the day (a tap returns to today), on a day. */
export function DayPicker({
  day,
  today,
  onChange,
}: {
  readonly day: string;
  readonly today: string;
  readonly onChange: (day: string) => void;
}) {
  const { theme } = useTheme();
  const date = formatDate(day, 'weekdayDayMonth');
  const center = {
    flex: 1,
    minHeight: theme.dimensions.touchTarget,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <IconButton
        icon="arrow_back"
        label={t('foodPrevDay')}
        onPress={() => onChange(shiftDay(day, -1))}
      />
      {day === today ? (
        <View accessible accessibilityRole="header" style={center}>
          <AppText variant="titleMedium">{t('today')}</AppText>
          <AppText variant="caption" tone="muted">
            {date}
          </AppText>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${date}. ${t('foodBackToToday')}`}
          onPress={() => onChange(today)}
          style={center}
        >
          <AppText variant="titleMedium">{date}</AppText>
          <AppText variant="caption" tone="accent">
            {t('foodBackToToday')}
          </AppText>
        </Pressable>
      )}
      <IconButton
        icon="arrow_forward"
        label={t('foodNextDay')}
        onPress={() => onChange(shiftDay(day, 1))}
      />
    </View>
  );
}
