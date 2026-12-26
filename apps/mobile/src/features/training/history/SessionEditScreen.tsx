import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { sessionSummary, type WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import {
  formatDate,
  formatLifted,
  formatMeasure,
  formatTime,
  t,
  tf,
  formatCount,
  formatNumber,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Dialog, ShapeBadge } from '@/ui';
import { estimatedMaxText } from '../logger/logger-model';
import { Ink } from '../parts/Ink';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { DeleteWorkoutDialog } from '../session/WorkoutDialogs';
import { SetEditRow } from './SessionEditRows';
import { saveDraft } from './session-edit-apply';
import { useLeaveGuard } from './use-leave-guard';
import {
  changesOf,
  editableSets,
  outcomeOf,
  mergeDraft,
  startDraft,
  type Draft,
  type DraftRow,
  type Outcome,
} from './session-edit-model';

/** What the save recomputed, in words (AC17): the volume, the set count, each exercise's best e1RM, and the times that stayed. */
function Saved({
  workout,
  outcome,
  unit,
  onDone,
}: {
  workout: WorkoutSession;
  outcome: Outcome;
  unit: 'kg' | 'lb';
  onDone: () => void;
}) {
  const { theme } = useTheme();
  const summary = sessionSummary(workout);
  const line = (
    key: 'sessionEditVolumeLine' | 'sessionEditSetsLine',
    before: string,
    after: string,
  ) => tf(key, { before, after });
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Card tone="accent" radius="hero" testID="session-edit-saved">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
          <ShapeBadge icon="check" shape="cookie12" tone="neutral" />
          <Ink on="accent" variant="titleMedium" accessibilityRole="header">
            {t('sessionEditSavedTitle')}
          </Ink>
        </View>
        {(outcome.volume.before !== null || outcome.volume.after !== null) && (
          <Ink on="accent">
            {line(
              'sessionEditVolumeLine',
              formatLifted(outcome.volume.before, unit),
              formatLifted(outcome.volume.after, unit),
            )}
          </Ink>
        )}
        {outcome.workingSets.before !== outcome.workingSets.after && (
          <Ink on="accent">
            {line(
              'sessionEditSetsLine',
              formatNumber(outcome.workingSets.before),
              formatNumber(outcome.workingSets.after),
            )}
          </Ink>
        )}
        {outcome.records.map((r) => {
          const before = estimatedMaxText(r.before, unit);
          const after = estimatedMaxText(r.after, unit);
          return (
            <Ink key={r.name} on="accent">
              {/* A change too small to show is no change to read about. */}
              {before !== after
                ? tf('sessionEditRecordMoved', { name: r.name, before, after })
                : tf('sessionEditRecordSame', { name: r.name, value: after })}
            </Ink>
          );
        })}
      </Card>
      <AppText tone="muted">{t('sessionEditSavedBody')}</AppText>
      <AppText variant="caption" tone="muted" testID="session-edit-kept">
        {tf('sessionEditKept', {
          date: formatDate(workout.localDate, 'weekdayDayMonth'),
          start: formatTime(workout.startedAt, workout.timezone),
          end: formatTime(workout.endedAt ?? workout.startedAt, workout.timezone),
          duration: formatMeasure(Math.round(summary.durationSeconds / 60), 'min'),
        })}
      </AppText>
      <AppButton label={t('done')} onPress={onDone} />
    </View>
  );
}

/** F-04 edit a finished workout: its sets as a draft, saved together; the times are never part of it (PRD 8.1, AC17). */
export function SessionEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const unit = profile.weightUnit;
  const workout = data.sessions.find((s) => s.id === id);
  const [touched, setTouched] = useState<Readonly<Record<string, Partial<DraftRow>>>>({});
  const [saved, setSaved] = useState<Outcome | null>(null);
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const before = useRef<readonly WorkoutSession[] | null>(null);
  const latest = useRef<Draft>({});
  const draft = workout ? mergeDraft(startDraft(workout, unit), touched) : {};
  // Try again re-runs the work it was given; it must send the draft as it is now, not as it was when Save was pressed.
  useEffect(() => {
    latest.current = draft;
  });
  const changes = workout ? changesOf(workout, draft, unit) : null;
  const dirty = changes !== null && changes.edits.length + changes.removals.length > 0;
  const guard = useLeaveGuard(dirty && saved === null);
  if (!workout || !changes || workout.status !== 'completed' || workout.deletedAt !== null)
    return <NotAvailable />;
  const title = tf('sessionEditTitle', { name: workout.name });
  if (saved)
    return (
      <TrainFrame title={title}>
        <Saved workout={workout} outcome={saved} unit={unit} onDone={() => router.back()} />
      </TrainFrame>
    );
  const save = () => {
    if (changes.invalid.length > 0) return setTried(true);
    if (!dirty) return;
    void run(async () => {
      before.current ??= store.getSnapshot().data.sessions;
      await saveDraft(store, workout.id, latest.current, unit);
      void store.sync();
      setSaved(outcomeOf(before.current, store.getSnapshot().data.sessions, workout.id));
    });
  };
  const live = editableSets(workout);
  return (
    <TrainFrame title={title}>
      <Banner
        kind="info"
        title={t('sessionEditBannerTitle')}
        message={t('sessionEditBannerBody')}
        testID="session-edit-banner"
      />
      <AppText tone="muted">{formatDate(workout.localDate, 'weekdayDayMonth')}</AppText>
      {dirty && <Chip tone="tonal" icon="edit" label={t('sessionEditDirty')} />}
      {live.length === 0 && <AppText tone="muted">{t('sessionEditNoSets')}</AppText>}
      {workout.instances.map((instance) => {
        const sets = editableSets(workout, instance.id);
        if (sets.length === 0) return null;
        const count = sets.filter((s) => !draft[s.id]?.removed).length;
        return (
          <Card key={instance.id} testID={`instance-${instance.id}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
              <ShapeBadge icon="fitness_center" shape="cookie12" tone="accent" />
              <View style={{ flex: 1 }}>
                <AppText variant="titleMedium" accessibilityRole="header">
                  {instance.exercise.name}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {formatCount('setCount', count)}
                </AppText>
              </View>
            </View>
            {sets.map((set, index) => {
              const row = draft[set.id];
              if (!row) return null;
              return (
                <SetEditRow
                  key={set.id}
                  n={index + 1}
                  set={set}
                  exercise={instance.exercise}
                  row={row}
                  unit={unit}
                  bad={tried && changes.invalid.includes(set.id)}
                  onChange={(patch) =>
                    setTouched((prev) => ({ ...prev, [set.id]: { ...prev[set.id], ...patch } }))
                  }
                  onDetails={() =>
                    router.push({
                      pathname: '/set-edit',
                      params: { sessionId: workout.id, setId: set.id },
                    })
                  }
                />
              );
            })}
          </Card>
        );
      })}
      {tried && changes.invalid.length > 0 && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t('sessionEditInvalid')}
        </AppText>
      )}
      <ActionFailure failure={failure} />
      <AppButton
        label={t('save')}
        icon="check"
        loading={busy}
        disabled={!dirty && changes.invalid.length === 0}
        onPress={save}
      />
      <AppButton
        label={t('deleteWorkout')}
        icon="delete"
        variant="outline"
        disabled={busy}
        onPress={() => setConfirm(true)}
      />
      <DeleteWorkoutDialog
        visible={confirm}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void run(async () => {
            await store.deleteWorkout(workout.id);
            void store.sync();
            guard.disarm();
            router.replace({ pathname: '/session/[id]', params: { id: workout.id } });
          });
        }}
      />
      <Dialog
        visible={guard.pending}
        title={t('sessionEditLeaveTitle')}
        message={t('sessionEditLeaveBody')}
        confirmLabel={t('sessionEditLeaveKeep')}
        cancelLabel={t('sessionEditLeaveDiscard')}
        onConfirm={guard.stay}
        onCancel={guard.leave}
        onDismiss={guard.stay}
        testID="leave-dialog"
      />
    </TrainFrame>
  );
}
