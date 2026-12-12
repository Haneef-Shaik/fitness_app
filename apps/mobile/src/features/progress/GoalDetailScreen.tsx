import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { localDateAt, type Goal, type TodayGoalProgress } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { deleteGoal, saveGoal } from '@/data/api';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { NotFoundState } from '@/states/NotFoundState';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Dialog, Header, Screen } from '@/ui';
import { GoalBaselineReview } from './GoalBaselineReview';
import { goalProgressFor } from './goal-model';
import { goalStateLine, goalValue, percentText } from './goal-text';
import { writeFailureCopy } from './write-errors';
import { useWriteIntents } from './use-write-intents';

type Measure = { value: number; performedAt: string };
type Patch = Partial<Goal>;

/**
 * What makes two taps the same intended change: the goal, the revision it was made from and the values asked for. A
 * reference baseline's cutoff is the moment of its first attempt, so it is not part of the key (the retry resends it).
 */
function saveKey(goal: Goal, patch: Patch) {
  const fields = Object.entries(patch)
    .filter(([name]) => !(name === 'baselineCutoff' && patch.baselineSetId === null))
    .sort(([a], [b]) => a.localeCompare(b));
  return `save:${goal.id}:${goal.revision}:${JSON.stringify(fields)}`;
}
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
  const { theme } = useTheme();
  const router = useRouter();
  const [confirm, setConfirm] = useState<'complete' | 'delete' | null>(null);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);
  const { intentFor, settle } = useWriteIntents();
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

  async function write(key: string, work: () => Promise<void>, after?: () => void) {
    setBusy(true);
    setProblem(null);
    try {
      await store.onlineWrite(work);
      settle(key);
      after?.();
    } catch (e) {
      setProblem(writeFailureCopy(e));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }
  // Each write keeps one operation id per intended change, so a retry after a lost reply is replayed, not doubled.
  const save = (g: Goal, patch: Patch) => {
    const key = saveKey(g, patch);
    const intent = intentFor(key, patch);
    return write(key, () =>
      saveGoal({ ...g, ...intent.input }, profile.id, {
        baseRevision: g.revision,
        operationId: intent.operationId,
      }),
    );
  };
  const remove = (g: Goal) => {
    const key = `delete:${g.id}:${g.revision}`;
    const intent = intentFor(key, null);
    return write(
      key,
      () => deleteGoal(g, profile.id, { operationId: intent.operationId }),
      () => router.back(),
    );
  };
  const ink = { color: theme.colors.onPrimaryContainer };

  const reached = progress.state === 'progress' && progress.reached;
  return (
    <Screen>
      <Header title={goal.name} back />
      <Card tone="accent" testID="goal-state">
        {progress.state === 'progress' && !reached && (
          <AppText variant="numberLarge" style={ink}>
            {percentText(progress.progress)}
          </AppText>
        )}
        {progress.state === 'baseline_only' ? (
          <AppText variant="title" style={ink}>
            {t('goalNoMeasurement')}
          </AppText>
        ) : (
          progress.state !== 'baseline_needs_review' && (
            <AppText variant="title" style={ink}>
              {goalStateLine(goal, progress, zone, profile.weightUnit)}
            </AppText>
          )
        )}
        {current && goal.type !== 'maintenance' ? (
          <AppText style={ink}>
            {tf('goalNowLine', {
              current: value(current.value),
              baseline: value(goal.baseline),
              target: value(goal.target),
            })}
          </AppText>
        ) : goal.type === 'maintenance' ? (
          <AppText style={ink}>
            {tf('goalRangeLine', {
              low: value(goal.rangeMin ?? goal.target),
              high: value(goal.rangeMax ?? goal.target),
            })}
          </AppText>
        ) : (
          <AppText style={ink}>
            {tf('goalBaselineLine', { baseline: value(goal.baseline), target: value(goal.target) })}
          </AppText>
        )}
        {progress.state === 'not_measured' && (
          <AppText style={ink}>{t('goalNotMeasuredBody')}</AppText>
        )}
        {reached && goal.status === 'active' && (
          <AppButton
            label={t('goalMarkComplete')}
            variant="secondary"
            onPress={() => setConfirm('complete')}
          />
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
