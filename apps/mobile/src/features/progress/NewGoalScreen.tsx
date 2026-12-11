import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { goalSchema, localDateAt, type Goal } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { saveGoal } from '@/data/api';
import {
  KG_PER_LB,
  formatCount,
  formatDate,
  formatMeasure,
  labelWithUnit,
  t,
  tf,
  type CopyKey,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, Field, Header, Screen, StatePanel } from '@/ui';
import {
  baselineCandidates,
  strengthOptions,
  validateGoalDraft,
  type BaselineCandidate,
  type StrengthMetric,
  type StrengthOption,
} from './goal-model';
import { writeFailureCopy } from './write-errors';

type GoalType = 'loss' | 'gain' | 'maintenance' | 'strength';
const TYPES: readonly { key: GoalType; label: CopyKey }[] = [
  { key: 'loss', label: 'loss' },
  { key: 'gain', label: 'gain' },
  { key: 'maintenance', label: 'goalTypeMaintain' },
  { key: 'strength', label: 'strength' },
];
const METRICS: readonly { key: StrengthMetric; label: CopyKey; detail: CopyKey }[] = [
  { key: 'max_load', label: 'metricMaxLoad', detail: 'metricMaxLoadDetail' },
  { key: 'e1rm', label: 'metricE1rm', detail: 'metricE1rmDetail' },
  { key: 'reps', label: 'metricReps', detail: 'metricRepsDetail' },
];
const BASIS: Record<StrengthOption['loadBasis'], CopyKey> = {
  total: 'basisTotal',
  per_hand: 'basisPerHand',
  none: 'basisNone',
};
const optionKey = (o: StrengthOption) => `${o.exerciseId}:${o.exerciseVersion}:${o.loadBasis}`;
const num = (text: string) => {
  const v = text.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(v) ? Number(v) : null;
};
export const metricValueText = (metric: Goal['metric'], value: number) =>
  metric === 'reps' ? formatCount('repCount', value) : formatMeasure(value, 'kg');
export function candidateLabel(c: BaselineCandidate, metric: StrengthMetric) {
  return tf('goalCandidate', {
    date: formatDate(c.localDate),
    set: tf('goalSetLoadReps', { load: formatMeasure(c.loadKg ?? 0, 'kg'), reps: String(c.reps) }),
    value: metricValueText(metric, c.value),
  });
}

/**
 * J-02 a new goal. A body goal follows weight (MB-6). A strength goal takes two steps (J-02, J-02a): an exercise version
 * and load basis the member has done with one metric, then a baseline set (or a reference value) and a target. The goal
 * is sent as the goal.save command with its operation id kept in the draft.
 */
export function NewGoalScreen() {
  const { store, profile, data } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const today = localDateAt(new Date(), profile.timezone);
  const unit = profile.weightUnit;
  const toKg = (v: number) => (unit === 'lb' ? v * KG_PER_LB : v);
  const draft = useDraft('new-goal', {
    id: Crypto.randomUUID(),
    operationId: Crypto.randomUUID(),
    type: 'loss',
    step: '1',
    option: '',
    metric: '',
    fixedLoad: '',
    baselineSet: '',
    reference: '',
    name: '',
    baseline: '',
    target: '',
    rangeMin: '',
    rangeMax: '',
    deadline: '',
  });
  const d = draft.value;
  const set = (patch: Partial<typeof d>) => draft.setValue((old) => ({ ...old, ...patch }));
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const type = (TYPES.find((x) => x.key === d.type)?.key ?? 'loss') as GoalType;
  const options = strengthOptions(data.sessions);
  const option = options.find((o) => optionKey(o) === d.option);
  const metric = METRICS.find((m) => m.key === d.metric)?.key;
  const fixedLoad = num(d.fixedLoad);
  const candidates =
    option && metric
      ? baselineCandidates(data.sessions, option, metric, metric === 'reps' ? fixedLoad : null)
      : [];
  const chosen = candidates.find((c) => c.setId === d.baselineSet);

  async function send(goal: Goal) {
    setBusy(true);
    try {
      await store.onlineWrite(() =>
        saveGoal(goal, profile.id, { baseRevision: 0, operationId: d.operationId }),
      );
      await draft.clear();
      router.back();
    } catch (e) {
      setProblem(writeFailureCopy(e));
    } finally {
      setBusy(false);
    }
  }

  function createBody() {
    setProblem(null);
    const check = validateGoalDraft(type, d, today);
    if (!check.ok) return setProblem(check.error);
    const goal = goalSchema.parse({
      id: d.id,
      name: d.name.trim(),
      type,
      metric: 'weight',
      exerciseId: null,
      exerciseVersion: null,
      loadBasis: null,
      fixedLoadKg: null,
      baseline: toKg(check.baseline),
      baselineSetId: null,
      baselineCutoff: new Date().toISOString(),
      startDate: today,
      deadline: check.deadline,
      target: toKg(check.target),
      rangeMin: check.rangeMin === null ? null : toKg(check.rangeMin),
      rangeMax: check.rangeMax === null ? null : toKg(check.rangeMax),
      status: 'active',
      notes: '',
      revision: 1,
      deletedAt: null,
    });
    void send(goal);
  }

  function createStrength() {
    setProblem(null);
    if (!option || !metric) return;
    const reference = num(d.reference);
    const baseline = chosen?.value ?? reference;
    if (baseline === null || baseline === undefined) return setProblem('goalErrBaselineSet');
    const check = validateGoalDraft('strength', { ...d, baseline: String(baseline) }, today);
    if (!check.ok) return setProblem(check.error);
    const goal = goalSchema.parse({
      id: d.id,
      name: d.name.trim(),
      type: 'strength',
      metric,
      exerciseId: option.exerciseId,
      exerciseVersion: option.exerciseVersion,
      loadBasis: option.loadBasis,
      fixedLoadKg: metric === 'reps' ? fixedLoad : null,
      baseline,
      baselineSetId: chosen?.setId ?? null,
      baselineCutoff: chosen?.performedAt ?? new Date().toISOString(),
      startDate: today,
      deadline: check.deadline,
      target: check.target,
      rangeMin: null,
      rangeMax: null,
      status: 'active',
      notes: '',
      revision: 1,
      deletedAt: null,
    });
    void send(goal);
  }

  const nameField = (
    <Field label={t('goalName')} value={d.name} onChangeText={(name) => set({ name })} />
  );
  const deadlineField = (
    <Field
      label={t('deadline')}
      value={d.deadline}
      placeholder={t('dateFormat')}
      onChangeText={(deadline) => set({ deadline })}
    />
  );
  const error = problem && <AppText tone="error">{t(problem)}</AppText>;

  if (type === 'strength' && d.step === '2' && option && metric)
    return (
      <Screen>
        <Header title={t('goalTargetTitle')} back />
        <AppText variant="label" tone="muted">
          {t('goalStep2')}
        </AppText>
        <AppText variant="title">{t('goalBaselineSource')}</AppText>
        <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
          {candidates.slice(0, 12).map((c) => (
            <Choice
              key={c.setId}
              label={candidateLabel(c, metric)}
              selected={d.baselineSet === c.setId}
              onPress={() => set({ baselineSet: c.setId, reference: '' })}
            />
          ))}
        </View>
        <Field
          label={
            metric === 'reps'
              ? t('goalReferenceLabel')
              : labelWithUnit(t('goalReferenceLabel'), 'kg')
          }
          value={d.reference}
          inputMode="decimal"
          onChangeText={(reference) => set({ reference, baselineSet: '' })}
        />
        {nameField}
        <Field
          label={metric === 'reps' ? t('target') : labelWithUnit(t('target'), 'kg')}
          value={d.target}
          inputMode="decimal"
          onChangeText={(target) => set({ target })}
        />
        {deadlineField}
        <Card>
          <AppText tone="muted">{t('goalSavedMetric')}</AppText>
        </Card>
        {error}
        <AppButton label={t('goalCreateStrength')} loading={busy} onPress={createStrength} />
        <AppButton label={t('goalBack')} variant="outline" onPress={() => set({ step: '1' })} />
      </Screen>
    );

  return (
    <Screen>
      <Header title={t('newGoal')} back />
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {TYPES.map((x) => (
          <Choice
            key={x.key}
            label={t(x.label)}
            selected={type === x.key}
            onPress={() => set({ type: x.key })}
          />
        ))}
      </View>
      {type === 'strength' ? (
        <>
          <AppText variant="label" tone="muted">
            {t('goalStep1')}
          </AppText>
          <AppText variant="title">{t('goalStrengthTitle')}</AppText>
          {!options.length ? (
            <StatePanel kind="empty" title={t('goalNoSets')} />
          ) : (
            <>
              <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
                {options.map((o) => (
                  <Choice
                    key={optionKey(o)}
                    label={tf('goalOption', { name: o.name, basis: t(BASIS[o.loadBasis]) })}
                    selected={d.option === optionKey(o)}
                    onPress={() => set({ option: optionKey(o), baselineSet: '' })}
                  />
                ))}
              </View>
              <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
                {METRICS.map((m) => (
                  <Card key={m.key} tone={d.metric === m.key ? 'tonal' : 'surface'}>
                    <Choice
                      label={t(m.label)}
                      selected={d.metric === m.key}
                      onPress={() => set({ metric: m.key, baselineSet: '' })}
                    />
                    <AppText variant="caption" tone="muted">
                      {t(m.detail)}
                    </AppText>
                  </Card>
                ))}
              </View>
              {metric === 'reps' && (
                <Field
                  label={t('goalFixedLoad')}
                  value={d.fixedLoad}
                  inputMode="decimal"
                  onChangeText={(fixedLoad) => set({ fixedLoad })}
                />
              )}
            </>
          )}
          <AppText variant="caption" tone="muted">
            {t('goalAssistedNote')}
          </AppText>
          <AppButton
            label={t('goalNext')}
            disabled={!option || !metric || (metric === 'reps' && fixedLoad === null)}
            onPress={() => set({ step: '2' })}
          />
        </>
      ) : (
        <>
          {nameField}
          <Field
            label={labelWithUnit(t('baseline'), unit)}
            value={d.baseline}
            inputMode="decimal"
            onChangeText={(baseline) => set({ baseline })}
          />
          {type === 'maintenance' ? (
            <>
              <Field
                label={labelWithUnit(t('goalRangeMin'), unit)}
                value={d.rangeMin}
                inputMode="decimal"
                onChangeText={(rangeMin) => set({ rangeMin })}
              />
              <Field
                label={labelWithUnit(t('goalRangeMax'), unit)}
                value={d.rangeMax}
                inputMode="decimal"
                onChangeText={(rangeMax) => set({ rangeMax })}
              />
            </>
          ) : (
            <Field
              label={labelWithUnit(t('target'), unit)}
              value={d.target}
              inputMode="decimal"
              onChangeText={(target) => set({ target })}
            />
          )}
          {deadlineField}
          {error}
          <AppButton label={t('goalCreate')} loading={busy} onPress={createBody} />
        </>
      )}
    </Screen>
  );
}
