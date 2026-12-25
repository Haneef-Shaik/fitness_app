import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { addDays } from '@fitlog/domain';
import { formatDate, labelWithUnit, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Card,
  Choice,
  DateField,
  Field,
  Header,
  Screen,
  StatePanel,
} from '@/ui';
import type { StrengthMetric } from './goal-model';
import { candidateLabel, strengthOptionName } from './goal-text';
import { liftKey } from './lift-progress';
import { GOAL_METRICS, GOAL_TYPES, useNewGoal, type GoalType, type NewGoal } from './use-new-goal';

const TYPE_LABEL: Record<GoalType, CopyKey> = {
  loss: 'loss',
  gain: 'gain',
  maintenance: 'goalTypeMaintain',
  strength: 'strength',
};
const METRIC_COPY: Record<StrengthMetric, { label: CopyKey; detail: CopyKey }> = {
  max_load: { label: 'metricMaxLoad', detail: 'metricMaxLoadDetail' },
  e1rm: { label: 'metricE1rm', detail: 'metricE1rmDetail' },
  reps: { label: 'metricReps', detail: 'metricRepsDetail' },
};
/** The furthest a target date can be set, in days (ten years). */
const DEADLINE_DAYS = 3652;
/** The newest starting sets are enough to choose from. */
const MAX_CANDIDATES = 12;

function NumberField({
  goal,
  field,
  label,
}: {
  goal: NewGoal;
  field: 'target' | 'rangeMin' | 'rangeMax' | 'fixedLoad';
  label: string;
}) {
  return (
    <Field
      label={label}
      value={goal.d[field]}
      inputMode="decimal"
      onChangeText={(text) => goal.set({ [field]: text })}
    />
  );
}

/** The optional target date, the name filled in from the target, what went wrong, and the button that creates the goal. */
function GoalEnd({
  goal,
  label,
  onCreate,
}: {
  goal: NewGoal;
  label: string;
  onCreate: () => void;
}) {
  const { theme } = useTheme();
  const { d, set, today, name } = goal;
  return (
    <>
      <View style={{ gap: theme.spacing.sm }}>
        <DateField
          label={t('deadline')}
          value={d.deadline}
          onChange={(deadline) => set({ deadline })}
          placeholder={t('datePick')}
          openYear={Number(today.slice(0, 4))}
          min={today}
          max={addDays(today, DEADLINE_DAYS)}
        />
        {d.deadline !== '' && (
          <AppButton
            label={t('dateRemove')}
            variant="outline"
            onPress={() => set({ deadline: '' })}
          />
        )}
      </View>
      <View style={{ gap: theme.spacing.sm }}>
        <Field
          label={t('goalName')}
          value={name}
          onChangeText={(text) => set({ name: text, nameEdited: 'yes' })}
        />
        {!d.nameEdited && !d.name && (
          <AppText variant="bodyMedium" tone="muted">
            {t('goalNameHint')}
          </AppText>
        )}
      </View>
      {goal.problem && <AppText tone="error">{t(goal.problem)}</AppText>}
      <AppButton label={label} loading={goal.busy} onPress={onCreate} />
    </>
  );
}

/** A goal on body weight: where it starts, and the target or the range to stay in. */
function BodyGoalForm({ goal }: { goal: NewGoal }) {
  const { theme } = useTheme();
  const { start, unit, set } = goal;
  return (
    <>
      <View style={{ gap: theme.spacing.sm }}>
        <Field
          label={labelWithUnit(t('goalStartWeight'), unit)}
          value={start.text}
          inputMode="decimal"
          onChangeText={(baseline) =>
            set({ baseline, baselineEdited: 'yes', baselineKg: '', baselineFrom: '' })
          }
        />
        {start.from && (
          <AppText variant="bodyMedium" tone="muted">
            {tf('goalStartFrom', { date: formatDate(start.from, 'dayMonth') })}
          </AppText>
        )}
      </View>
      {goal.type === 'maintenance' ? (
        <>
          <NumberField
            goal={goal}
            field="rangeMin"
            label={labelWithUnit(t('goalRangeMin'), unit)}
          />
          <NumberField
            goal={goal}
            field="rangeMax"
            label={labelWithUnit(t('goalRangeMax'), unit)}
          />
        </>
      ) : (
        <NumberField
          goal={goal}
          field="target"
          label={labelWithUnit(t('goalTargetWeight'), unit)}
        />
      )}
      <GoalEnd goal={goal} label={t('goalCreate')} onCreate={goal.createBody} />
    </>
  );
}

function MetricChoices({ goal }: { goal: NewGoal }) {
  const { theme } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
      {GOAL_METRICS.map((m) => (
        <Card key={m} tone={goal.metric === m ? 'tonal' : 'surface'}>
          <Choice
            label={t(METRIC_COPY[m].label)}
            selected={goal.metric === m}
            onPress={() => goal.set({ metric: m, baselineSet: '' })}
          />
          <AppText variant="bodyMedium" tone="muted">
            {t(METRIC_COPY[m].detail)}
          </AppText>
        </Card>
      ))}
    </View>
  );
}

/** J-02, step 1: a lift the member has done, and what to improve about it. */
function StrengthPick({ goal }: { goal: NewGoal }) {
  const { theme } = useTheme();
  const { options, option, metric, set } = goal;
  if (!options.length) return <StatePanel kind="empty" title={t('goalNoSets')} />;
  return (
    <>
      <AppText variant="label" tone="muted">
        {t('goalStep1')}
      </AppText>
      <AppText variant="title" accessibilityRole="header">
        {t('goalStrengthTitle')}
      </AppText>
      <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
        {options.map((o) => (
          <Choice
            key={liftKey(o)}
            label={strengthOptionName(o)}
            selected={option === o}
            onPress={() => set({ option: liftKey(o), baselineSet: '' })}
          />
        ))}
      </View>
      <AppText variant="bodyMedium" tone="muted">
        {t('goalAssistedNote')}
      </AppText>
      <AppText variant="title" accessibilityRole="header">
        {t('goalMetricTitle')}
      </AppText>
      <MetricChoices goal={goal} />
      {metric === 'reps' && (
        <NumberField
          goal={goal}
          field="fixedLoad"
          label={labelWithUnit(t('goalFixedLoad'), goal.unit)}
        />
      )}
      <AppButton
        label={t('goalNext')}
        disabled={!option || !metric || (metric === 'reps' && goal.fixedLoad === null)}
        onPress={() => set({ step: '2' })}
      />
    </>
  );
}

/** J-02a, step 2: the set the goal starts from (or a typed number), and the target. */
function StrengthTarget({ goal, metric }: { goal: NewGoal; metric: StrengthMetric }) {
  const { theme } = useTheme();
  const { d, set, candidates } = goal;
  const label = (text: string) => (metric === 'reps' ? text : labelWithUnit(text, goal.unit));
  return (
    <>
      <AppText variant="label" tone="muted">
        {t('goalStep2')}
      </AppText>
      <AppText variant="title" accessibilityRole="header">
        {t('goalBaselineSource')}
      </AppText>
      {!candidates.length && <AppText tone="muted">{t('goalNoCandidates')}</AppText>}
      <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
        {candidates.slice(0, MAX_CANDIDATES).map((c) => (
          <Choice
            key={c.setId}
            label={candidateLabel(c, metric, goal.unit)}
            selected={d.baselineSet === c.setId}
            onPress={() => set({ baselineSet: c.setId, reference: '' })}
          />
        ))}
      </View>
      <Field
        label={label(t('goalReferenceLabel'))}
        value={d.reference}
        inputMode="decimal"
        onChangeText={(reference) => set({ reference, baselineSet: '' })}
      />
      <NumberField goal={goal} field="target" label={label(t('target'))} />
      <AppText variant="bodyMedium" tone="muted">
        {t('goalSavedMetric')}
      </AppText>
      <GoalEnd goal={goal} label={t('goalCreateStrength')} onCreate={goal.createStrength} />
      <AppButton label={t('goalBack')} variant="outline" onPress={() => set({ step: '1' })} />
    </>
  );
}

/**
 * J-02 a new goal. A body goal follows weight (MB-6). A strength goal takes two steps (J-02, J-02a): an exercise version
 * and load basis the member has done with one metric, then a starting set (or a typed number) and a target.
 */
export function NewGoalScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const goal = useNewGoal(() => (router.canGoBack() ? router.back() : router.replace('/goals')));
  const { type, metric, option } = goal;
  if (type === 'strength' && goal.d.step === '2' && option && metric)
    return (
      // Its own key, so step 2 opens at the top and not where step 1 was scrolled to.
      <Screen key="target">
        <Header title={t('goalTargetTitle')} back />
        <StrengthTarget goal={goal} metric={metric} />
      </Screen>
    );
  return (
    <Screen key="start">
      <Header title={t('newGoal')} back />
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {GOAL_TYPES.map((x) => (
          <Choice
            key={x}
            label={t(TYPE_LABEL[x])}
            selected={type === x}
            onPress={() => goal.set({ type: x })}
          />
        ))}
      </View>
      {type === 'strength' ? <StrengthPick goal={goal} /> : <BodyGoalForm goal={goal} />}
    </Screen>
  );
}
