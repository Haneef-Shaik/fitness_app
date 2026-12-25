import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { goalSchema, localDateAt, type Goal } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { saveGoal } from '@/data/api';
import type { CopyKey } from '@/lib/i18n';
import {
  baselineCandidates,
  strengthOptions,
  typedNumber,
  validateGoalDraft,
  type GoalCheck,
  type StrengthMetric,
} from './goal-model';
import { bodyGoalName, goalName, startingWeight, strengthGoalName } from './goal-prefill';
import {
  fixedLoadFrom,
  targetToKg,
  targetToMetric,
  typedToKg,
  typedToMetric,
  type WeightUnit,
} from './goal-units';
import { liftKey } from './lift-progress';
import { writeFailureCopy } from './write-errors';

export const GOAL_TYPES = ['loss', 'gain', 'maintenance', 'strength'] as const;
export type GoalType = (typeof GOAL_TYPES)[number];
export const GOAL_METRICS: readonly StrengthMetric[] = ['max_load', 'e1rm', 'reps'];

const emptyDraft = () => ({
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
  nameEdited: '',
  baseline: '',
  baselineEdited: '',
  target: '',
  rangeMin: '',
  rangeMax: '',
  deadline: '',
  // Fixed on the first send, so a retry after a lost reply sends the same command (same operation id, same input).
  baselineKg: '',
  baselineFrom: '',
  cutoff: '',
  started: '',
});
type Draft = ReturnType<typeof emptyDraft>;
type Checked = Extract<GoalCheck, { ok: true }>;

/** What every new goal shares; the type's own fields are added by its form. */
const baseGoal = (d: Draft, name: string, check: Checked, today: string) => ({
  id: d.id,
  name: name.trim(),
  baselineCutoff: d.cutoff || new Date().toISOString(),
  startDate: d.started || today,
  deadline: check.deadline,
  status: 'active',
  notes: '',
  revision: 1,
  deletedAt: null,
});

/** A body goal's target or range in kilograms. A range keeps its middle as the target, which nothing is measured against. */
function bodyTarget(type: GoalType, check: Checked, unit: WeightUnit) {
  const { target, rangeMin, rangeMax } = check;
  return {
    target:
      type === 'maintenance'
        ? typedToKg(target, unit)
        : targetToKg(target, unit, type === 'loss' ? 'up' : 'down'),
    rangeMin: rangeMin === null ? null : targetToKg(rangeMin, unit, 'down'),
    rangeMax: rangeMax === null ? null : targetToKg(rangeMax, unit, 'up'),
  };
}

/**
 * The state of the new-goal form (J-02). The name and the starting weight are filled in from what the app knows until the
 * member edits them. The goal is sent as the goal.save command with its operation id kept in the draft.
 */
export function useNewGoal(onDone: () => void) {
  const { store, profile, data } = useMember();
  const today = localDateAt(new Date(), profile.timezone);
  const unit = profile.weightUnit;
  const draft = useDraft('new-goal', emptyDraft());
  const d = draft.value;
  const set = (patch: Partial<Draft>) => draft.setValue((old) => ({ ...old, ...patch }));
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);

  const type = GOAL_TYPES.find((x) => x === d.type) ?? 'loss';
  const options = strengthOptions(data.sessions);
  const option = options.find((o) => liftKey(o) === d.option);
  const metric = GOAL_METRICS.find((m) => m === d.metric);
  const lifted =
    option && metric === 'reps'
      ? baselineCandidates(data.sessions, option, 'max_load', null).map((c) => c.value)
      : [];
  const fixedLoad =
    metric === 'reps' ? fixedLoadFrom(typedNumber(d.fixedLoad), unit, lifted) : null;
  const candidates =
    option && metric ? baselineCandidates(data.sessions, option, metric, fixedLoad) : [];
  const chosen = candidates.find((c) => c.setId === d.baselineSet);
  const start = startingWeight(d, data.body, unit);
  const suggested =
    type !== 'strength'
      ? bodyGoalName(d, unit)
      : option && metric
        ? strengthGoalName(d, option.name, metric, fixedLoad, unit)
        : '';
  const name = goalName(d, suggested);

  async function send(fields: object, kept: Partial<Draft> = {}) {
    const parsed = goalSchema.safeParse(fields);
    if (!parsed.success) return setProblem('bodyErrInvalid');
    const goal: Goal = parsed.data;
    set({ cutoff: goal.baselineCutoff, started: goal.startDate, ...kept });
    setBusy(true);
    try {
      await store.onlineWrite(() =>
        saveGoal(goal, profile.id, { baseRevision: 0, operationId: d.operationId }),
      );
      await draft.clear();
      onDone();
    } catch (e) {
      setProblem(writeFailureCopy(e));
    } finally {
      setBusy(false);
    }
  }

  function createBody() {
    setProblem(null);
    const fields = { ...d, name, baseline: start.text };
    const check = validateGoalDraft(
      type,
      // A target typed for another kind of goal says nothing about a range.
      type === 'maintenance' ? { ...fields, target: '' } : fields,
      today,
    );
    if (!check.ok) return setProblem(check.error);
    if (start.kg === null) return setProblem('goalErrBaseline');
    void send(
      {
        ...baseGoal(d, name, check, today),
        type,
        metric: 'weight',
        exerciseId: null,
        exerciseVersion: null,
        loadBasis: null,
        fixedLoadKg: null,
        baseline: start.kg,
        baselineSetId: null,
        ...bodyTarget(type, check, unit),
      },
      { baseline: start.text, baselineKg: String(start.kg), baselineFrom: start.from ?? '' },
    );
  }

  function createStrength() {
    setProblem(null);
    if (!option || !metric) return;
    const typed = typedNumber(d.reference);
    const baseline = chosen?.value ?? (typed === null ? null : typedToMetric(metric, typed, unit));
    if (baseline === null) return setProblem('goalErrBaselineSet');
    const check = validateGoalDraft('strength', { ...d, name, baseline: String(baseline) }, today);
    if (!check.ok) return setProblem(check.error);
    void send({
      ...baseGoal(d, name, check, today),
      ...(chosen ? { baselineCutoff: chosen.performedAt } : {}),
      type: 'strength',
      metric,
      exerciseId: option.exerciseId,
      exerciseVersion: option.exerciseVersion,
      loadBasis: option.loadBasis,
      fixedLoadKg: fixedLoad,
      baseline,
      baselineSetId: chosen?.setId ?? null,
      target: targetToMetric(metric, check.target, unit),
      rangeMin: null,
      rangeMax: null,
    });
  }

  return {
    d,
    set,
    today,
    unit,
    type,
    options,
    option,
    metric,
    fixedLoad,
    candidates,
    start,
    name,
    problem,
    busy,
    createBody,
    createStrength,
  };
}
export type NewGoal = ReturnType<typeof useNewGoal>;
