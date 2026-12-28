import { Fragment, useEffect, useMemo } from 'react';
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
import { AppText, Card, ListRow, Screen } from '@/ui';
import { LARGE_TEXT } from '@/ui/large-text';
import { goalStateLine } from '@/features/progress/goal-text';
import { Figure } from '@/features/progress/Figure';
import { IconButton } from '@/features/progress/IconButton';
import { CardBoundary } from './CardBoundary';
import { GlanceRow } from './GlanceRow';
import { NutritionCard } from './NutritionCard';
import { QuickActions } from './QuickActions';
import { PlanCard } from './PlanCard';
import { PushOffer } from './PushOffer';
import { cardInput, visibleCards, type TodayCard } from './today-model';
import { useLocalToday } from './use-local-today';
import { useTodayLayout } from './use-today-layout';

type Member = ReturnType<typeof useMember>;

function BodyCard({ summary, member }: { summary: TodaySummary; member: Member }) {
  const router = useRouter();
  const { latest, sevenDay } = summary.body;
  const unit = member.profile.weightUnit;
  const average =
    sevenDay && sevenDay.count > 1
      ? tf('todayBodyAverage', {
          value: formatWeight(sevenDay.value, unit),
          days: formatCount('dayCount', sevenDay.count),
        })
      : null;
  return (
    <GlanceRow
      title={t('bodyWeight')}
      line={
        latest ? tf('todayBodyOn', { date: formatDate(latest.localDate) }) : t('todayBodyEmpty')
      }
      onOpen={() => router.push('/body/weight')}
      addLabel={t('todayLogWeight')}
      onAdd={() => router.push('/body-add')}
    >
      {latest && (
        <Figure
          value={weightFromKg(latest.value, unit)}
          unit={unit}
          variant="numberMedium"
          testID="today-body-latest"
        />
      )}
      {average && <AppText variant="bodyMedium">{average}</AppText>}
    </GlanceRow>
  );
}

function GoalsCard({ summary, member }: { summary: TodaySummary; member: Member }) {
  const router = useRouter();
  if (summary.goals.length === 0)
    return (
      <GlanceRow
        title={t('goals')}
        line={t('todayGoalsEmpty')}
        onOpen={() => router.push('/goals')}
        addLabel={t('todaySetGoal')}
        onAdd={() => router.push('/goal-new')}
      />
    );
  return (
    <Card>
      <Pressable accessibilityRole="link" onPress={() => router.push('/goals')}>
        <AppText variant="titleMedium">{t('goals')}</AppText>
      </Pressable>
      {summary.goals.map((g) => (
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
      ))}
    </Card>
  );
}

const CARDS: Record<
  TodayCard,
  (props: { summary: TodaySummary; member: Member; date: string }) => React.ReactElement
> = {
  workout: PlanCard,
  nutrition: NutritionCard,
  body: BodyCard,
  goals: GoalsCard,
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
  const { theme, fontScale } = useTheme();
  const stacked = fontScale >= LARGE_TEXT;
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
  const cards = visibleCards(layout, { resume: workout?.action === 'resume' });
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {/* At large text the buttons go under the name: beside them it was split in the middle of a word. */}
        <View
          testID="today-header"
          style={{
            flexDirection: stacked ? 'column' : 'row',
            alignItems: stacked ? 'flex-start' : 'center',
            gap: theme.spacing.sm,
          }}
        >
          <View style={{ ...(!stacked && { flex: 1 }), gap: theme.spacing.xs }}>
            <AppText variant="caption" tone="muted">
              {formatDate(date, 'weekdayDayMonth')}
            </AppText>
            <AppText variant="headline">{profile.displayName}</AppText>
          </View>
          <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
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
        </View>
        <CachedContent {...cachedState(member)}>
          <View style={{ gap: theme.spacing.lg }}>
            {cards.length === 0 && <PushOffer />}
            {cards.map((card, index) => (
              <Fragment key={card}>
                <TodayCardView card={card} input={input} member={member} />
                {/* Under the first card, so it never takes the place of today's workout. */}
                {index === 0 && <PushOffer />}
              </Fragment>
            ))}
          </View>
        </CachedContent>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: theme.spacing.lg,
          }}
        >
          {pending && (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/sync')}
              style={{
                flexShrink: 1,
                minHeight: theme.dimensions.touchTarget,
                justifyContent: 'center',
              }}
            >
              <AppText tone="muted" variant="caption">
                {t('pendingSync')}
              </AppText>
            </Pressable>
          )}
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
