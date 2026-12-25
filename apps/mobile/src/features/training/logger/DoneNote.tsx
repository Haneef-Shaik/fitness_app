import { View } from 'react-native';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Chip } from '@/ui';

/** The planned sets of an exercise are done: says so, and leads on. Another set can still be logged on the pad below. */
export function DoneNote({
  sets,
  ahead,
  onAhead,
}: {
  sets: number;
  /** The next exercise with work left; null when the plan is finished. */
  ahead: string | null;
  onAhead: () => void;
}) {
  const { theme } = useTheme();
  return (
    <View
      testID="exercise-done"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: theme.spacing.md,
      }}
    >
      <AppText variant="bodyMedium" tone="muted">
        {ahead
          ? tf('loggerExerciseSetsDone', { sets: formatCount('setCount', sets) })
          : t('loggerPlanDone')}
      </AppText>
      <Chip
        label={ahead ? tf('loggerGoTo', { name: ahead }) : t('finishNow')}
        icon="arrow_forward"
        onPress={onAhead}
      />
    </View>
  );
}
