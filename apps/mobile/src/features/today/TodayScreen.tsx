import { useEffect, useMemo } from 'react';
import { markStartup } from '@/lib/startup-trace';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { todaySummary, type TodayInput, type TodaySummary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, formatWeight, t, tf, weightFromKg } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { plannedForToday } from '@/features/training/schedule/plan-schedule';
import { cachedState } from '@/features/progress/cached-state';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow, Screen } from '@/ui';
import { goalStateLine } from '@/features/progress/goal-text';
import { Figure } from '@/features/progress/Figure';
import { IconButton } from '@/features/progress/IconButton';
import { CardBoundary } from './CardBoundary';
import { NutritionCard } from './NutritionCard';
import { QuickActions } from './QuickActions';
import { WeekCard } from './WeekCard';
import { WorkoutCard } from './WorkoutCard';
import { cardInput, visibleCards, type TodayCard } from './today-model';
import { useLocalToday } from './use-local-today';
import { useTodayLayout } from './use-today-layout';

type Member = ReturnType<typeof useMember>;

function BodyCard({ summary, member }: { summary: TodaySummary; member: Member }) {
  const router = useRouter();
  const { latest, sevenDay } = summary.body;
  const unit = member.profile.weightUnit;
  return (
    <Card tone="tonal">
      <Pressable accessibilityRole="link" onPress={() => router.push('/body/weight')}>
        <AppText variant="title">{t('bodyWeight')}</AppText>
        {latest ? (
          <>
            <Figure
              value={weightFromKg(latest.value, unit)}
              unit={unit}
              testID="today-body-latest"
            />
            <AppText>{tf('todayBodyOn', { date: formatDate(latest.localDate) })}</AppText>
            {sevenDay && sevenDay.count > 1 && (
              <AppText>
                {tf('todayBodyAverage', {
                  value: formatWeight(sevenDay.value, unit),
                  days: formatCount('dayCount', sevenDay.count),
                })}
              </AppText>
            )}
          </>
        ) : (
          <AppText>{t('todayBodyEmpty')}</AppText>
        )}
      </Pressable>
      <AppButton
        label={t('todayLogWeight')}
        variant="outline"
        icon="add"
        onPress={() => router.push('/body-add')}
      />
    </Card>
  );
}

function GoalsCard({ summary, member }: { summary: TodaySummary; member: Member }) {
  const router = useRouter();
  return (
    <Card>
      <Pressable accessibilityRole="link" onPress={() => router.push('/goals')}>
        <AppText variant="title">{t('goals')}</AppText>
      </Pressable>
      {summary.goals.length ? (
        summary.goals.map((g) => (
          <ListRow
            key={g.id}
            title={g.name}
            supporting={goalStateLine(
              g,
              g.progress,
              member.profile.timezone,
              member.profile.weightUnit,
            )}
            onPress={() => router.push({ pathname: '/goal/[id]', params: { id: g.id } })}
          />
        ))
      ) : (
        <>
          <AppText tone="muted">{t('todayGoalsEmpty')}</AppText>
          <AppButton
            label={t('todaySetGoal')}
            variant="outline"
            onPress={() => router.push('/goal-new')}
          />
        </>
      )}
    </Card>
  );
}

const CARDS: Record<
  TodayCard,
  (props: { summary: TodaySummary; member: Member; date: string }) => React.ReactElement
> = {
  workout: WorkoutCard,
  nutrition: NutritionCard,
  body: BodyCard,
  goals: GoalsCard,
  week: WeekCard,
};

/** One card: its own summary from its own sources, inside its own boundary (PRD 11.3). */
function TodayCardView({
  card,
  input,
  member,
}: {
  card: TodayCard;
  input: TodayInput;
  member: Member;
}) {
  const source = useMemo(() => cardInput(card, input), [card, input]);
  return (
    <CardBoundary card={card} resetKey={source}>
      <CardBody card={card} input={source} member={member} />
    </CardBoundary>
  );
}
function CardBody({ card, input, member }: { card: TodayCard; input: TodayInput; member: Member }) {
  const summary = todaySummary(input);
  const Body = CARDS[card];
  return <Body summary={summary} member={member} date={input.date} />;
}

export function TodayScreen() {
  markStartup('today-render');
  useEffect(() => {
    markStartup('today-committed');
  }, []);
  const member = useMember();
  const { data, profile, operations } = member;
  const { theme } = useTheme();
  const router = useRouter();
  const date = useLocalToday(profile.timezone);
  const { layout } = useTodayLayout(profile.id);
  const input = useMemo<TodayInput>(
    () => ({
      date,
      weeklyGoal: profile.weeklyGoal,
      sessions: data.sessions,
      occurrences: plannedForToday(data.programmes, data.occurrences),
      meals: data.meals,
      targets: data.targets,
      body: data.body,
      goals: data.goals,
    }),
    [date, profile.weeklyGoal, data],
  );
  const workout = useMemo(() => {
    try {
      return todaySummary(cardInput('workout', input)).workout;
    } catch {
      return null;
    }
  }, [input]);
  const pending = operations.some((o) => o.status !== 'synced');
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <View style={{ flex: 1, gap: theme.spacing.xs }}>
            <AppText variant="caption" tone="muted">
              {formatDate(date, 'weekdayDayMonth')}
            </AppText>
            <AppText variant="headline">{profile.displayName}</AppText>
          </View>
          <IconButton
            icon="search"
            label={t('todaySearch')}
            onPress={() => router.push('/search')}
          />
          <IconButton
            icon="notifications"
            label={t('todayNotifications')}
            onPress={() => router.push('/notifications')}
          />
          <IconButton
            icon="settings"
            label={t('settings')}
            onPress={() => router.push('/settings')}
          />
        </View>
        <CachedContent {...cachedState(member)}>
          <View style={{ gap: theme.spacing.lg }}>
            {visibleCards(layout, { resume: workout?.action === 'resume' }).map((card) => (
              <TodayCardView key={card} card={card} input={input} member={member} />
            ))}
          </View>
        </CachedContent>
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/sync')}
            style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
          >
            <AppText tone="muted" variant="caption">
              {t(pending ? 'pendingSync' : 'synced')}
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/today-customize')}
            style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
          >
            <AppText tone="accent" variant="label">
              {t('todayCustomize')}
            </AppText>
          </Pressable>
        </View>
        {/* Room for the quick-actions button over the last row. */}
        <View style={{ height: theme.dimensions.buttonHeight }} />
      </Screen>
      <QuickActions workout={workout} />
    </View>
  );
}
