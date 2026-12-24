import { useEffect, useMemo } from 'react';
import { markStartup } from '@/lib/startup-trace';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { addDays, todaySummary, type TodayInput, type TodaySummary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import {
  formatCount,
  formatDate,
  formatMeasure,
  formatNumber,
  formatWeight,
  t,
  tf,
  weekdayName,
  weightFromKg,
} from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { cachedState } from '@/features/progress/cached-state';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow, ProgressRing, Screen } from '@/ui';
import { MomentumAsset } from '@/ui/MomentumAsset';
import { goalStateLine } from '@/features/progress/goal-text';
import { Figure } from '@/features/progress/Figure';
import { IconButton } from '@/features/progress/IconButton';
import { CardBoundary } from './CardBoundary';
import { QuickActions } from './QuickActions';
import { useWorkoutAction } from './use-workout-action';
import { cardInput, visibleCards, weekLeft, type TodayCard } from './today-model';
import { useLocalToday } from './use-local-today';
import { useTodayLayout } from './use-today-layout';

type Member = ReturnType<typeof useMember>;

function WorkoutCard({ summary, member }: { summary: TodaySummary; member: Member }) {
  const { theme } = useTheme();
  const router = useRouter();
  const { run, error } = useWorkoutAction(summary.workout);
  const w = summary.workout;
  const active =
    w.action === 'resume' ? member.data.sessions.find((s) => s.id === w.sessionId) : null;
  const day =
    w.action === 'start'
      ? member.data.programmes
          .find((p) => p.id === w.programmeId)
          ?.days.find((d) => d.id === w.dayId)
      : undefined;
  // A finished day is not an empty one: name what was done, and still offer another.
  const done =
    w.action === 'choose'
      ? member.data.sessions.find(
          (s) => s.localDate === summary.date && s.status === 'completed' && s.deletedAt === null,
        )
      : undefined;
  const title = active?.name ?? day?.name ?? done?.name;
  const ink = { color: theme.colors.onPrimaryContainer };
  return (
    <Card tone="accent" style={{ padding: theme.spacing.xl, borderRadius: theme.radius.hero }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <View style={{ flex: 1, gap: theme.spacing.sm }}>
          <AppText variant="label" style={ink}>
            {t(
              w.action === 'resume'
                ? 'activeWorkout'
                : w.action === 'start'
                  ? 'todayPlanLabel'
                  : done
                    ? 'workoutComplete'
                    : 'todayChooseTitle',
            )}
          </AppText>
          {(w.action !== 'choose' || done) && (
            <AppText variant="display" style={ink}>
              {title ?? t('scratchWorkout')}
            </AppText>
          )}
          {day && (
            <AppText style={ink}>{formatCount('exerciseCount', day.exercises.length)}</AppText>
          )}
        </View>
        <MomentumAsset name="imgCookie12" size={theme.dimensions.heroArt} />
      </View>
      {w.action === 'choose' ? (
        <AppButton
          label={t('todayChoose')}
          variant="secondary"
          onPress={() => router.push('/train')}
        />
      ) : (
        <AppButton
          label={t(w.action === 'resume' ? 'resumeWorkout' : 'startWorkout')}
          variant="secondary"
          icon="play_arrow"
          onPress={() => {
            void run();
          }}
        />
      )}
      {!!error && <AppText tone="error">{error}</AppText>}
    </Card>
  );
}

function NutritionCard({ summary }: { summary: TodaySummary }) {
  const { theme } = useTheme();
  const router = useRouter();
  const protein = summary.nutrition.nutrients.protein;
  const logged = summary.nutrition.logged && protein.known !== null;
  // A glance, not a lab reading: whole grams here; the food diary keeps every item's own figures.
  const grams = (value: number | null) => (value === null ? value : Math.round(value));
  // What is left comes from the rounded figure on screen, so the two always add up.
  const remaining =
    protein.target === null || protein.known === null
      ? protein.remaining
      : Math.round(protein.target - Math.round(protein.known));
  const amount =
    protein.target === null
      ? formatMeasure(grams(protein.known), 'g')
      : tf('todayProteinOf', {
          value: formatNumber(grams(protein.known) ?? 0),
          target: formatMeasure(protein.target, 'g'),
        });
  const left = protein.incomplete
    ? t('incomplete')
    : remaining === null
      ? protein.target === null
        ? t('noTargets')
        : null
      : remaining >= 0
        ? tf('todayProteinLeft', { value: formatMeasure(remaining, 'g') })
        : tf('todayProteinOver', { value: formatMeasure(-remaining, 'g') });
  return (
    <Card>
      <AppText variant="title">{t('protein')}</AppText>
      {logged ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg }}>
          <ProgressRing
            value={protein.known ?? 0}
            target={protein.target}
            label={t('protein')}
            unit="g"
            incomplete={protein.incomplete}
          />
          <View style={{ flex: 1, gap: theme.spacing.xs }}>
            <AppText variant="title" testID="today-protein">
              {amount}
            </AppText>
            {left !== null && <AppText tone="muted">{left}</AppText>}
          </View>
        </View>
      ) : (
        <AppText tone="muted">{t('todayNutritionEmpty')}</AppText>
      )}
      <AppButton
        label={t('todayAddFood')}
        variant="outline"
        icon="add"
        onPress={() => router.push('/food')}
      />
    </Card>
  );
}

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
            {sevenDay && (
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

function WeekCard({ summary, date }: { summary: TodaySummary; date: string }) {
  const { theme } = useTheme();
  const { week } = summary;
  const left = weekLeft(week);
  return (
    <Card>
      <AppText variant="title">
        {tf('weekProgress', {
          done: formatNumber(week.completed),
          goal: formatNumber(week.goal ?? 0),
        })}
      </AppText>
      {left !== null && left > 0 && (
        <AppText tone="accent">{formatCount('sessionsLeft', left)}</AppText>
      )}
      {left === 0 && week.completed > 0 && <AppText tone="accent">{t('todayWeekClosed')}</AppText>}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {Array.from({ length: 7 }, (_, i) => addDays(week.from, i)).map((d) => {
          const logged = week.days.includes(d);
          const day = formatDate(d, 'full');
          return (
            <View
              key={d}
              accessible
              accessibilityLabel={tf(logged ? 'todayDayLogged' : 'todayDayOpen', { day })}
              style={{ alignItems: 'center', gap: theme.spacing.sm }}
            >
              <View
                style={{
                  width: theme.dimensions.dayMarker,
                  height: theme.dimensions.dayMarker,
                  borderRadius: theme.radius.full,
                  backgroundColor: logged
                    ? theme.colors.primaryContainer
                    : theme.colors.surfaceHighest,
                  borderWidth: d === date ? theme.dimensions.focusRing : 0,
                  borderColor: theme.colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {logged && (
                  <MomentumAsset
                    name="imgCheck"
                    size={theme.dimensions.iconSmall}
                    tint={theme.colors.onPrimaryContainer}
                  />
                )}
              </View>
              <AppText variant="caption" tone={d === date ? 'accent' : 'muted'}>
                {weekdayName(d, 'narrow')}
              </AppText>
            </View>
          );
        })}
      </View>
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
      occurrences: data.occurrences,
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
