import { View } from 'react-native';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';
import type { SimilarExercise } from './similar-name';

/** PRD 6.1: a similar name warns but never blocks. An archived look-alike offers to be opened (and restored) instead of a second one. */
export function SimilarNotice({
  similar,
  onOpen,
}: {
  similar: SimilarExercise;
  onOpen: () => void;
}) {
  const { theme } = useTheme();
  const { exercise, exact } = similar;
  const key = exercise.archived
    ? 'manageSimilarArchived'
    : exact
      ? 'manageSimilarExact'
      : 'manageSimilarNear';
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText tone="muted" accessibilityLiveRegion="polite">
        {tf(key, { name: exercise.name })}
      </AppText>
      <AppButton label={t('manageSimilarOpen')} variant="outline" onPress={onOpen} />
    </View>
  );
}
