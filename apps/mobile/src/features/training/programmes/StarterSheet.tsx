import { View } from 'react-native';
import { formatCount, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Sheet } from '@/ui';
import { withName } from '../parts/DayWorkoutCard';
import { dayTitle } from './focus';
import { weekdayText } from './programme-model';
import type { Starter } from './starters';

/** What a ready-made plan holds, so a member knows what they are taking before they take it. */
export function StarterSheet({
  starter,
  busy,
  useNow,
  onUse,
  onDismiss,
}: {
  starter: Starter | null;
  busy: boolean;
  /** Taking it makes it the plan in use; false when another plan is, and this one only joins the list. */
  useNow: boolean;
  onUse: (starter: Starter) => void;
  onDismiss: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Sheet
      visible={starter !== null}
      title={starter?.name ?? t('trainStartersTitle')}
      closeLabel={t('close')}
      onDismiss={onDismiss}
      footer={
        starter && (
          <AppButton
            label={t(useNow ? 'authPlanUse' : 'trainStarterAddMine')}
            loading={busy}
            onPress={() => onUse(starter)}
          />
        )
      }
    >
      {starter && (
        <View style={{ gap: theme.spacing.lg }}>
          {starter.days.map((day) => (
            <View key={day.id} style={{ gap: theme.spacing.xs }}>
              <AppText variant="titleMedium" accessibilityRole="header">
                {dayTitle(day.name, day.exercises).title}
              </AppText>
              <AppText variant="label" tone="muted">
                {withName(
                  weekdayText(day.weekdays) || formatCount('exerciseCount', day.exercises.length),
                  dayTitle(day.name, day.exercises).name,
                )}
              </AppText>
              <AppText tone="muted">{day.exercises.map((e) => e.exercise.name).join(', ')}</AppText>
            </View>
          ))}
          <AppText variant="caption" tone="muted">
            {t('trainStarterChangeLater')}
          </AppText>
        </View>
      )}
    </Sheet>
  );
}
