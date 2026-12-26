import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { localDateAt, type Goal, type TodayGoalProgress } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { deleteGoal, saveGoal } from '@/data/api';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { NotFoundState } from '@/states/NotFoundState';
import { AppButton, AppText, Card, Dialog, Header, Screen } from '@/ui';
import { GoalBaselineReview } from './GoalBaselineReview';
import { goalProgressFor } from './goal-model';
import { goalValue } from './goal-text';
import { GoalStateCard } from './GoalStateCard';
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
/** A date with the word that says which date it is. */
function DateLine({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();
  return (
    <View
      accessible
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        columnGap: theme.spacing.md,
      }}
    >
      <AppText tone="muted">{label}</AppText>
      <AppText variant="titleSmall">{value}</AppText>
    </View>
  );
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
      () => (router.canGoBack() ? router.back() : router.replace('/goals')),
    );
  };

  return (
    <Screen>
      <Header title={goal.name} back />
      <GoalStateCard goal={goal} progress={progress} onComplete={() => setConfirm('complete')} />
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
          unit={profile.weightUnit}
          busy={busy}
          onSave={(patch) => void save(goal, patch)}
        />
      )}
      <Card>
        <DateLine label={t('goalStarted')} value={formatDate(goal.startDate)} />
        <DateLine
          label={t('goalTargetDate')}
          value={goal.deadline ? formatDate(goal.deadline) : t('goalNoTargetDate')}
        />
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
      <AppButton label={t('goalDelete')} variant="danger" onPress={() => setConfirm('delete')} />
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
