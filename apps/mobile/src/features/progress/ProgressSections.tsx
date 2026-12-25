import type { ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import {
  addDays,
  adherence,
  bodyLatest,
  bodyMovingAverage,
  todaySummary,
  trainingRecords,
} from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, formatNumber, t, tf, weightFromKg } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow } from '@/ui';
import { adherenceText } from './AnalyticsScreen';
import { Figure } from './Figure';
import { BODY_FIELDS, metricFromParam } from './body-model';
import { fieldName, metricText } from './body-text';
import { bodyChangeOver, bodyChangeText, liftChangeText, liftText } from './change-text';
import { goalGroups, goalProgressFor } from './goal-model';
import { goalStateLine } from './goal-text';
import { LIFT_PERIOD_DAYS, MAIN_LIFTS, liftProgress, type LiftProgress } from './lift-progress';
import { useBodyFields } from './use-body-fields';

const WEIGHT_PERIOD_DAYS = 30;
/** A weekly goal is at most a workout a day, so the bar never needs more parts than this. */
const MAX_WEEK_PARTS = 7;

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="title" accessibilityRole="header">
        {title}
      </AppText>
      {note ? (
        <AppText variant="bodyMedium" tone="muted">
          {note}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

/** One part per workout of the weekly goal, filled as they are done. The figure above says the same in words. */
function WeekParts({ done, goal }: { done: number; goal: number }) {
  const { theme } = useTheme();
  const ink = theme.colors.onPrimaryContainer;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', gap: theme.spacing.xs }}
    >
      {Array.from({ length: Math.min(goal, MAX_WEEK_PARTS) }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: theme.spacing.md,
            borderRadius: theme.radius.full,
            borderWidth: theme.dimensions.focusRing,
            borderColor: ink,
            backgroundColor: i < done ? ink : undefined,
          }}
        />
      ))}
    </View>
  );
}

/** This week against the weekly goal, counted as Today counts it, and the plan over 30 days. */
export function ProgressWeek({ today }: { today: string }) {
  const { data, profile } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const { week } = todaySummary({
    ...data,
    date: today,
    weeklyGoal: profile.weeklyGoal,
    meals: [],
    targets: [],
    body: [],
    goals: [],
  });
  const plan = adherence(data.occurrences, today, { from: addDays(today, -29), to: today });
  const goal = week.goal || null;
  const left = goal === null ? null : goal - week.completed;
  const done = formatNumber(week.completed);
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <Card tone="accent" radius="hero">
        <AppText variant="titleMedium">{t('progressWeekWorkouts')}</AppText>
        {/* Digits only: the scoreboard face has no Devanagari. The words are in the label. */}
        <AppText
          variant="numberLarge"
          testID="progress-week"
          accessibilityLabel={
            goal === null ? done : tf('progressWeekOf', { done, goal: formatNumber(goal) })
          }
        >
          {goal === null ? done : `${done}/${formatNumber(goal)}`}
        </AppText>
        {goal !== null && <WeekParts done={week.completed} goal={goal} />}
        {left !== null && (
          <AppText>
            {left > 0
              ? tf('progressWeekLeft', { count: formatNumber(left) })
              : t('progressWeekDone')}
          </AppText>
        )}
      </Card>
      {plan && (
        <ListRow
          testID="progress-planned"
          title={t('progressPlanned')}
          supporting={t('progressPlannedSub')}
          figure={adherenceText(plan)}
          onPress={() =>
            router.push({
              pathname: '/analytics/[view]',
              params: { view: 'adherence', range: '30' },
            })
          }
        />
      )}
    </View>
  );
}

function liftLine(lift: LiftProgress, unit: 'kg' | 'lb'): string {
  const change = lift.change
    ? liftChangeText(lift.change, unit)
    : t(lift.days ? 'progressLiftOnce' : 'progressLiftNone');
  return lift.metric === 'load' ? tf('progressLiftHeaviest', { change }) : change;
}

/** Each main lift: its record, and how the latest day compares with the first in the period. */
export function ProgressLifts({ today }: { today: string }) {
  const { data, profile } = useMember();
  const router = useRouter();
  const lifts = liftProgress(data.sessions, today);
  if (!lifts.length)
    return (
      <Card>
        <AppText variant="title">{t('noRecords')}</AppText>
        <AppText tone="muted">{t('noRecordsBody')}</AppText>
        {trainingRecords(data.sessions).length === 0 && (
          <AppButton
            label={t('startWorkout')}
            variant="secondary"
            onPress={() => router.push('/workout-start')}
          />
        )}
      </Card>
    );
  return (
    <Section title={t('progressLifts')} note={t('progressLiftsNote')}>
      {lifts.slice(0, MAIN_LIFTS).map((lift) => (
        <ListRow
          key={lift.key}
          testID={`lift-${lift.key}`}
          title={lift.name}
          supporting={liftLine(lift, profile.weightUnit)}
          figure={liftText(lift.best, profile.weightUnit)}
          onPress={() =>
            router.push({
              pathname: '/analytics/[view]',
              params: { view: 'progression', range: `${LIFT_PERIOD_DAYS}`, lift: lift.key },
            })
          }
        />
      ))}
      <ListRow
        title={t('progressAllLifts')}
        supporting={t('progressAllLiftsSub')}
        onPress={() => router.push({ pathname: '/analytics/[view]', params: { view: 'records' } })}
      />
    </Section>
  );
}

/** The latest weight, how it changed over 30 days, and its seven-day mean. */
export function ProgressWeight({ today }: { today: string }) {
  const { data, profile } = useMember();
  const router = useRouter();
  const units = { weightUnit: profile.weightUnit, lengthUnit: profile.lengthUnit };
  const latest = bodyLatest(data.body, 'weight');
  const mean = bodyMovingAverage(data.body, 'weight', today);
  const change = bodyChangeOver(data.body, 'weight', today, WEIGHT_PERIOD_DAYS);
  return (
    <Card tone="high">
      <AppText variant="title" accessibilityRole="header">
        {t('bodyWeight')}
      </AppText>
      {latest ? (
        <>
          <Figure
            value={weightFromKg(latest.value, units.weightUnit)}
            unit={units.weightUnit}
            variant="numberLarge"
            testID="progress-weight-latest"
          />
          <AppText testID="progress-weight-change">
            {change ? bodyChangeText('weight', change, units) : t('progressWeightOnce')}
          </AppText>
          <AppText variant="bodyMedium" tone="muted">
            {tf('todayBodyOn', { date: formatDate(latest.localDate) })}
          </AppText>
          {mean && mean.count > 1 && (
            <AppText variant="bodyMedium" tone="muted">
              {tf('todayBodyAverage', {
                value: metricText('weight', mean.value, units),
                days: formatCount('dayCount', mean.count),
              })}
            </AppText>
          )}
          <AppButton
            label={t('bodySeeTrend')}
            variant="outline"
            onPress={() => router.push('/body/weight')}
          />
        </>
      ) : (
        <AppText tone="muted">{t('todayBodyEmpty')}</AppText>
      )}
      <AppButton
        label={t('goalLogWeight')}
        icon="add"
        variant="secondary"
        onPress={() => router.push('/body-add')}
      />
    </Card>
  );
}

/** The other things the member tracks, their photos, and the choice of what to track. */
export function ProgressMeasurements() {
  const { data, profile } = useMember();
  const router = useRouter();
  const { value: fields } = useBodyFields(profile.id);
  const units = { weightUnit: profile.weightUnit, lengthUnit: profile.lengthUnit };
  return (
    <Section title={t('progressMeasurements')}>
      {BODY_FIELDS.filter((f) => f !== 'weight' && fields.includes(f)).map((field) => {
        const metric = metricFromParam(field);
        const value = metric && bodyLatest(data.body, metric);
        return (
          <ListRow
            key={field}
            title={fieldName(field)}
            supporting={value ? formatDate(value.localDate) : t('todayBodyEmpty')}
            {...(metric && value ? { figure: metricText(metric, value.value, units) } : {})}
            onPress={() => router.push({ pathname: '/body/[metric]', params: { metric: field } })}
          />
        );
      })}
      <ListRow title={t('bodyPhotos')} onPress={() => router.push('/photos')} />
      <ListRow title={t('bodyFieldsLink')} onPress={() => router.push('/body-fields')} />
    </Section>
  );
}

/** Active goals with where each stands; the way to the rest, or to a first one. */
export function ProgressGoals({ today }: { today: string }) {
  const { data, profile } = useMember();
  const router = useRouter();
  const groups = goalGroups(data.goals);
  const active = groups.find((g) => g.status === 'active')?.goals ?? [];
  return (
    <Section title={t('goals')} {...(groups.length ? {} : { note: t('progressGoalsNone') })}>
      {active.map((goal) => (
        <ListRow
          key={goal.id}
          title={goal.name}
          supporting={goalStateLine(
            goal,
            goalProgressFor(goal, data, today),
            profile.timezone,
            profile.weightUnit,
          )}
          onPress={() => router.push({ pathname: '/goal/[id]', params: { id: goal.id } })}
        />
      ))}
      {groups.length > 0 ? (
        <ListRow title={t('progressAllGoals')} onPress={() => router.push('/goals')} />
      ) : (
        <AppButton
          label={t('newGoal')}
          icon="add"
          variant="secondary"
          onPress={() => router.push('/goal-new')}
        />
      )}
    </Section>
  );
}
