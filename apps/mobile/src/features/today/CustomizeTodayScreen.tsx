import { Platform, Switch, View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Banner, Card, Header, Screen } from '@/ui';
import { IconButton } from '@/features/progress/IconButton';
import { DEFAULT_LAYOUT, moveCard, toggleCard, type TodayCard } from './today-model';
import { useTodayLayout } from './use-today-layout';

const NAMES: Record<TodayCard, { title: CopyKey; detail: CopyKey }> = {
  workout: { title: 'cardWorkout', detail: 'cardWorkoutDetail' },
  nutrition: { title: 'cardNutrition', detail: 'cardNutritionDetail' },
  body: { title: 'cardBody', detail: 'cardBodyDetail' },
  goals: { title: 'cardGoals', detail: 'cardGoalsDetail' },
  week: { title: 'cardWeek', detail: 'cardWeekDetail' },
};

/** A web-only prop the native types do not know. */
const webThumb = (color: string) =>
  Platform.OS === 'web' ? ({ activeThumbColor: color } as object) : {};

/** B-02: show, hide and reorder the Today cards. Up and down buttons reorder, so it works without dragging. */
export function CustomizeTodayScreen() {
  const { profile } = useMember();
  const { theme } = useTheme();
  const { layout, save, saveFailed } = useTodayLayout(profile.id);
  return (
    <Screen>
      <Header
        title={t('todayCustomize')}
        back
        action={t('customizeReset')}
        onAction={() => {
          void save(DEFAULT_LAYOUT);
        }}
      />
      <AppText tone="muted">{t('customizeIntro')}</AppText>
      {saveFailed && <Banner kind="error" message={t('customizeSaveFailed')} />}
      <Card>
        {layout.order.map((card, index) => {
          const title = t(NAMES[card].title);
          return (
            <View
              key={card}
              style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}
            >
              <View style={{ flex: 1, gap: theme.spacing.xs }}>
                <AppText variant="label">{title}</AppText>
                <AppText variant="caption" tone="muted">
                  {t(NAMES[card].detail)}
                </AppText>
                {card === 'workout' && (
                  <AppText variant="caption" tone="muted">
                    {t('customizeRecovery')}
                  </AppText>
                )}
              </View>
              {index > 0 && (
                <IconButton
                  icon="expand_more"
                  flip
                  label={tf('customizeMoveUp', { card: title })}
                  onPress={() => {
                    void save(moveCard(layout, card, -1));
                  }}
                />
              )}
              {index < layout.order.length - 1 && (
                <IconButton
                  icon="expand_more"
                  label={tf('customizeMoveDown', { card: title })}
                  onPress={() => {
                    void save(moveCard(layout, card, 1));
                  }}
                />
              )}
              <Switch
                accessibilityLabel={tf('customizeShow', { card: title })}
                value={!layout.hidden.includes(card)}
                trackColor={{
                  true: theme.colors.primaryContainer,
                  false: theme.colors.surfaceHighest,
                }}
                thumbColor={theme.colors.onSurface}
                // react-native-web draws the thumb of a switch that is on in its own teal unless told otherwise.
                {...webThumb(theme.colors.onPrimaryContainer)}
                onValueChange={() => {
                  void save(toggleCard(layout, card));
                }}
              />
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}
