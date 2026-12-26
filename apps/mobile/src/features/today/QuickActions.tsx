import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, useWindowDimensions, View } from 'react-native';
import type { TodaySummary } from '@fitlog/domain';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Icon, Sheet } from '@/ui';
import { useWorkoutAction } from './use-workout-action';

/**
 * B-03 quick actions (PRD 19.1): start or resume a workout, add food and log body. The AI photo action appears only
 * with the AI entitlement, which arrives with the paywall goals, so it is not offered here.
 */
export function QuickActions({ workout }: { workout: TodaySummary['workout'] | null }) {
  const { theme } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  // On a wide window the button keeps to the content column's edge, where the hand and the eye already are.
  const beside = (width - theme.dimensions.contentMaxWidth) / 2;
  const [open, setOpen] = useState(false);
  const { run, error, busy, clearError } = useWorkoutAction(workout);
  const go = (path: '/food?add=1' | '/body-add') => {
    setOpen(false);
    router.push(path);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('quickActions')}
        onPress={() => {
          clearError();
          setOpen(true);
        }}
        style={{
          position: 'absolute',
          right: Math.max(theme.spacing.xl, beside),
          bottom: theme.spacing.xl,
          minWidth: theme.dimensions.buttonHeight,
          minHeight: theme.dimensions.buttonHeight,
          borderRadius: theme.radius.lg,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.primaryContainer,
        }}
      >
        <Icon name="add" role="onPrimaryContainer" />
      </Pressable>
      <Sheet
        visible={open}
        title={t('quickActions')}
        closeLabel={t('quickActionsClose')}
        onDismiss={() => setOpen(false)}
      >
        <View style={{ gap: theme.spacing.md }}>
          <AppButton
            testID="quick-workout"
            icon="play_arrow"
            label={t(workout?.action === 'resume' ? 'resumeWorkout' : 'startWorkout')}
            loading={busy}
            // The sheet stays open until the start settles, so a failure is shown where it was asked for.
            onPress={() => {
              if (busy) return;
              void run().then((started) => {
                if (started) setOpen(false);
              });
            }}
          />
          <AppButton
            testID="quick-food"
            label={t('todayAddFood')}
            icon="restaurant"
            variant="secondary"
            onPress={() => go('/food?add=1')}
          />
          <AppButton
            testID="quick-body"
            label={t('todayLogWeight')}
            icon="add"
            variant="secondary"
            onPress={() => go('/body-add')}
          />
          {!!error && (
            <AppText tone="error" testID="quick-error" accessibilityLiveRegion="polite">
              {error}
            </AppText>
          )}
        </View>
      </Sheet>
    </>
  );
}
