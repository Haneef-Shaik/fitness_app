import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { localDateAt, type Goal, type TodayGoalProgress } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { deleteGoal, saveGoal } from '@/data/api';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { NotFoundState } from '@/states/NotFoundState';
import { AppButton, AppText, Card, Dialog, Header, Screen } from '@/ui';
import { GoalBaselineReview } from './GoalBaselineReview';
import { goalProgressFor } from './goal-model';
import { goalStateLine, goalValue, percentText } from './goal-text';
import { writeFailureCopy } from './write-errors';

type Measure = { value: number; performedAt: string };
const outsideOf = (p: TodayGoalProgress): Measure | null =>
  'outsideWindow' in p ? p.outsideWindow : null;

/**
 * J-03 a goal's detail, J-03a baseline review, J-03b no new measurement and J-04 the outcome (PRD 11.2, AC19, AC42).
 * Every figure is the MB-6 status Today shows. Reaching the target only suggests completion: the goal completes when
 * the member confirms it. A set outside the goal's window is named, and never counted.
 */
export function GoalDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { store, profile, data } = useMember();
  const router = useRouter();
  const [confirm, setConfirm] = useState<'complete' | 'delete' | null>(null);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const goal = data.goals.find((g) => g.id === id && g.deletedAt === null);
  if (!goal)
    return (
      <Screen>
        <Header title={t('goals')} back />
        <NotFoundState onGoHome={() => router.replace('/today')} />
      </Screen>
    );
  const zone = profile.timezone;
  const today = localDateAt(new Date(), zone);
  const progress = goalProgressFor(goal, data, today);
  const value = (n: number) => goalValue(goal, n, profile.weightUnit);
  const outside = outsideOf(progress);
  const current = 'current' in progress ? progress.current : null;

  async function write(work: () => Promise<void>, after?: () => void) {
    setBusy(true);
    setProblem(null);
    try {
      await store.onlineWrite(work);
      after?.();
    } catch (e) {
      setProblem(writeFailureCopy(e));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }
  const save = (g: Goal, patch: Partial<Goal>) =>
    write(() =>
      saveGoal({ ...g, ...patch }, profile.id, {
        baseRevision: g.revision,
        operationId: Crypto.randomUUID(),
      }),
    );
  const remove = (g: Goal) =>
    write(
      () => deleteGoal(g, profile.id, { operationId: Crypto.randomUUID() }),
      () => router.back(),
    );

  const reached = progress.state === 'progress' && progress.reached;
  return (
    <Screen>
      <Header title={goal.name} back />
      <Card tone="accent" testID="goal-state">
        {progress.state === 'progress' && !reached && (
          <AppText variant="numberLarge">{percentText(progress.progress)}</AppText>
        )}
        {progress.state === 'baseline_only' ? (
          <AppText variant="title">{t('goalNoMeasurement')}</AppText>
        ) : (
          progress.state !== 'baseline_needs_review' && (
            <AppText variant="title">
              {goalStateLine(goal, progress, zone, profile.weightUnit)}
            </AppText>
          )
        )}
        {current && goal.type !== 'maintenance' ? (
          <AppText>
            {tf('goalNowLine', {
              current: value(current.value),
              baseline: value(goal.baseline),
              target: value(goal.target),
            })}
          </AppText>
        ) : goal.type === 'maintenance' ? (
          <AppText>
            {tf('goalRangeLine', {
              low: value(goal.rangeMin ?? goal.target),
              high: value(goal.rangeMax ?? goal.target),
            })}
          </AppText>
        ) : (
          <AppText>
            {tf('goalBaselineLine', { baseline: value(goal.baseline), target: value(goal.target) })}
          </AppText>
        )}
        {progress.state === 'not_measured' && (
          <AppText tone="muted">{t('goalNotMeasuredBody')}</AppText>
        )}
        {reached && goal.status === 'active' && (
          <AppButton label={t('goalMarkComplete')} onPress={() => setConfirm('complete')} />
        )}
      </Card>
      {outside && (
        <AppText tone="muted" testID="goal-outside">
          {tf('goalOutside', {
            value: value(outside.value),
            date: formatDate(localDateAt(outside.performedAt, zone)),
          })}
        </AppText>
      )}
      {progress.state === 'baseline_needs_review' && (
        <GoalBaselineReview
          goal={goal}
          sessions={data.sessions}
          busy={busy}
          onSave={(patch) => void save(goal, patch)}
        />
      )}
      <Card>
        <AppText>
          {goal.deadline
            ? tf('goalWindow', { from: formatDate(goal.startDate), to: formatDate(goal.deadline) })
            : tf('goalWindowOpen', { from: formatDate(goal.startDate) })}
        </AppText>
        {goal.type === 'strength' && (
          <>
            <AppText tone="muted">
              {goal.baselineSetId === null
                ? t('goalBaselineReference')
                : tf('goalBaselineLocked', {
                    date: formatDate(localDateAt(goal.baselineCutoff, zone)),
                  })}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t('goalBaselineLockedBody')}
            </AppText>
          </>
        )}
        {goal.type === 'strength' && current && 'performedAt' in current && (
          <AppText tone="muted">
            {tf('goalBest', { date: formatDate(localDateAt(current.performedAt, zone)) })}
          </AppText>
        )}
      </Card>
      {problem && <AppText tone="error">{t(problem)}</AppText>}
      {goal.type === 'strength' ? (
        <AppButton
          label={t('goalStartWorkout')}
          variant="outline"
          onPress={() => router.push('/train')}
        />
      ) : (
        <AppButton
          label={t('goalLogWeight')}
          variant="outline"
          onPress={() => router.push('/body-add')}
        />
      )}
      {goal.status !== 'completed' && (
        <AppButton
          label={goal.status === 'paused' ? t('goalResume') : t('goalPause')}
          variant="outline"
          loading={busy && confirm === null}
          onPress={() =>
            void save(goal, { status: goal.status === 'paused' ? 'active' : 'paused' })
          }
        />
      )}
      <AppButton label={t('goalDelete')} variant="outline" onPress={() => setConfirm('delete')} />
      <Dialog
        visible={confirm === 'complete'}
        title={t('goalReachedTitle')}
        message={tf('goalReachedBody', {
          name: goal.name,
          value: current ? value(current.value) : value(goal.target),
        })}
        confirmLabel={t('goalComplete')}
        cancelLabel={t('goalNotYet')}
        onConfirm={() => void save(goal, { status: 'completed' })}
        onCancel={() => setConfirm(null)}
        testID="goal-complete-dialog"
      />
      <Dialog
        visible={confirm === 'delete'}
        title={t('goalDeleteTitle')}
        message={t('goalDeleteBody')}
        confirmLabel={t('goalDeleteConfirm')}
        cancelLabel={t('cancel')}
        onConfirm={() => void remove(goal)}
        onCancel={() => setConfirm(null)}
        testID="goal-delete-dialog"
      />
    </Screen>
  );
}
