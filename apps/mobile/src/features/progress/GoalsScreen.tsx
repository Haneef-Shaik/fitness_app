import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppButton, AppText, Header, ListRow, Screen, StatePanel } from '@/ui';
import { goalGroups, goalProgressFor } from './goal-model';
import { goalStateLine, goalValue } from './goal-text';

/** J-01: active, paused and completed goals, each with its state from the member's own records. */
export function GoalsScreen() {
  const { data, profile, offline, lastLoadedAt } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const today = localDateAt(new Date(), profile.timezone);
  const groups = goalGroups(data.goals);
  return (
    <Screen>
      <Header title={t('goals')} back />
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={lastLoadedAt}
        timeZone={profile.timezone}
      >
        {!groups.length ? (
          <StatePanel
            kind="empty"
            title={t('noGoals')}
            body={t('noGoalsBody')}
            action={{ label: t('newGoal'), onPress: () => router.push('/goal-new') }}
          />
        ) : (
          groups.map((group) => (
            <View key={group.status} style={{ gap: theme.spacing.sm }}>
              <AppText variant="label" tone="muted">
                {t(group.status === 'completed' ? 'completed' : group.status)}
              </AppText>
              {group.goals.map((goal) => {
                // A completed goal is closed: it shows what it set out to do, not live progress.
                const supporting =
                  goal.status !== 'completed'
                    ? goalStateLine(
                        goal,
                        goalProgressFor(goal, data, today),
                        profile.timezone,
                        profile.weightUnit,
                      )
                    : goal.type === 'maintenance'
                      ? tf('goalRangeLine', {
                          low: goalValue(goal, goal.rangeMin ?? goal.target, profile.weightUnit),
                          high: goalValue(goal, goal.rangeMax ?? goal.target, profile.weightUnit),
                        })
                      : tf('goalBaselineLine', {
                          baseline: goalValue(goal, goal.baseline, profile.weightUnit),
                          target: goalValue(goal, goal.target, profile.weightUnit),
                        });
                return (
                  <ListRow
                    key={goal.id}
                    title={goal.name}
                    supporting={supporting}
                    onPress={() => router.push({ pathname: '/goal/[id]', params: { id: goal.id } })}
                  />
                );
              })}
            </View>
          ))
        )}
      </CachedContent>
      {groups.length > 0 && (
        <AppButton label={t('newGoal')} icon="add" onPress={() => router.push('/goal-new')} />
      )}
    </Screen>
  );
}
