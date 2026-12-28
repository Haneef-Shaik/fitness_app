import { View } from 'react-native';
import { localDateAt, type Goal, type TodayGoalProgress } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDay, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card } from '@/ui';
import { goalStateLine, goalValue, measuredOn, percentText } from './goal-text';

/** The share of the way done, drawn in the card's ink. The percentage above says the same in words. */
function WayBar({ share }: { share: number }) {
  const { theme } = useTheme();
  const ink = theme.colors.onPrimaryContainer;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        height: theme.spacing.lg,
        borderRadius: theme.radius.full,
        borderWidth: theme.dimensions.focusRing,
        borderColor: ink,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          width: `${Math.min(1, Math.max(0, share)) * 100}%`,
          height: '100%',
          backgroundColor: ink,
        }}
      />
    </View>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string | null }) {
  const { theme } = useTheme();
  const ink = { color: theme.colors.onPrimaryContainer };
  return (
    <View accessible style={{ flexGrow: 1, flexBasis: '28%', gap: theme.spacing.xs }}>
      <AppText variant="label" style={ink}>
        {label}
      </AppText>
      <AppText variant="titleMedium" style={ink}>
        {value}
      </AppText>
      {note ? (
        <AppText variant="caption" style={ink}>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

/** J-03: how far along the goal is, then where it started, where it is now and the target. */
export function GoalStateCard({
  goal,
  progress,
  onComplete,
}: {
  goal: Goal;
  progress: TodayGoalProgress;
  onComplete: () => void;
}) {
  const { profile } = useMember();
  const { theme } = useTheme();
  const ink = { color: theme.colors.onPrimaryContainer };
  const value = (n: number) => goalValue(goal, n, profile.weightUnit);
  const current = 'current' in progress ? progress.current : null;
  const on = measuredOn(progress, profile.timezone);
  const reached = progress.state === 'progress' && progress.reached;
  const range = goal.type === 'maintenance';
  return (
    <Card tone="accent" radius="hero" testID="goal-state">
      {progress.state === 'progress' && !reached ? (
        <>
          <AppText variant="numberLarge" style={ink}>
            {percentText(progress.progress)}
          </AppText>
          <AppText variant="titleMedium" style={ink}>
            {tf('goalOfTheWay', { target: value(goal.target) })}
          </AppText>
          <WayBar share={progress.progress} />
        </>
      ) : (
        <AppText variant="title" style={ink}>
          {goalStateLine(goal, progress, profile.timezone, profile.weightUnit)}
        </AppText>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
        <Stat label={t('goalStatStart')} value={value(goal.baseline)} />
        {current && (
          <Stat
            label={t('goalStatNow')}
            value={value(current.value)}
            note={on && formatDay(on, localDateAt(new Date(), profile.timezone))}
          />
        )}
        {range ? (
          <Stat
            label={t('goalStatRange')}
            value={tf('goalRangeLine', {
              low: value(goal.rangeMin ?? goal.target),
              high: value(goal.rangeMax ?? goal.target),
            })}
          />
        ) : (
          <Stat label={t('goalStatTarget')} value={value(goal.target)} />
        )}
      </View>
      {progress.state === 'not_measured' && (
        <AppText style={ink}>{t('goalNotMeasuredBody')}</AppText>
      )}
      {reached && goal.status === 'active' && (
        <AppButton label={t('goalMarkComplete')} variant="secondary" onPress={onComplete} />
      )}
    </Card>
  );
}
