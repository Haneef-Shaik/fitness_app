import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  epley,
  previousPerformance,
  type Exercise,
  trainingRecords,
  type Operation,
  type PerformedSet,
  type SessionInstance,
  type WorkoutSession,
} from '@fitlog/domain';
import type { MemberStore } from '@/data/member-store';
import type { MemberData, Profile } from '@/data/types';
import { formatCount, formatNumber, t, tf } from '@/lib/i18n';
import { signalMoment } from '@/motion/moments';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Header, ListRow, Screen, Sheet, WavyProgress } from '@/ui';
import { liveRecord, sessionsWithExercise, type LiveRecord } from './live-record';
import { answerTarget, canAnswer, confirmStep, markTopSet } from './progression-model';
import { ExerciseRow } from './ExerciseRow';
import { TargetCard } from './TargetCard';
import { IconButton, LoggerFrame, SyncLineView } from './LoggerFrame';
import {
  clockText,
  exerciseDone,
  liveSetsOf,
  nextToDo,
  resumeIndex,
  prefillFor,
  restState,
  restTotal,
  setProgress,
  setValueText,
  syncLine,
  upNext,
} from './logger-model';
import { RecordCelebration } from './RecordCelebration';
import { DoneNote } from './DoneNote';
import { LoggedBanner, RestPanel, type LoggedSummary, type RestNext } from './RestPanel';
import { draftFrom, draftPreview, type SetDraft } from './set-draft';
import { ExerciseHero, SetChips, SetPad } from './SetPad';
import { probeMark } from './js-lag-probe';
import { useRestEnd } from './use-rest-end';
import { useSetCommit } from './use-set-commit';
import { useClockAt, useTick } from './use-tick';
import { WorkoutComplete } from './WorkoutComplete';
import { FinishSheet } from '../session/FinishSheet';
import { DeleteWorkoutDialog, DiscardWorkoutDialog } from '../session/WorkoutDialogs';
import { SessionListSheet } from '../session/SessionListSheet';
import { useFollowSwap } from '../session/follow-swap';
import { indexAfter } from '../session/session-model';

/** What the logger reads from the member workspace (`useMember()` gives all of it). */
export interface LoggerMember {
  store: MemberStore;
  profile: Profile;
  data: MemberData;
  operations: Operation[];
  offline: boolean;
  syncing: boolean;
}

export interface LoggerNav {
  back: () => void;
  toSync: () => void;
  toEditSet: (setId: string) => void;
  toAddExercise: () => void;
  /** Opens the exercise library to replace one exercise of this workout (E-05). */
  toSwap?: (instanceId: string) => void;
  toPlates: () => void;
  toToday: () => void;
  toHistory: () => void;
}

type Confirm = 'finish' | 'discard' | 'delete';
const DURABLE_NOTE_MS = 3000;
/**
 * The sync the logger starts after a press or an edit is not the member asking for one: it keeps each queued operation's
 * backoff, so offline it does not re-send, re-mark and re-render every older workout's queue on every press (SC-1.perf).
 */
const AUTO_SYNC = { respectBackoff: true } as const;
const UNDO_DELETE_MS = 10_000;

/** The e1RM of the set being entered when it would beat the member's best, so the pad can show "Record pace". */
function usePace(
  sessions: readonly WorkoutSession[],
  workout: WorkoutSession | undefined,
  instance: SessionInstance | undefined,
  draft: SetDraft,
  unit: 'kg' | 'lb',
) {
  const best = useMemo(() => {
    if (!workout || !instance) return null;
    // Only the sessions that did this exercise: its record is the same, and the rest of the history is not scanned.
    const history = [
      ...sessionsWithExercise(sessions, instance.exercise).filter((s) => s.id !== workout.id),
      { ...workout, status: 'completed' as const },
    ];
    return (
      trainingRecords(history).find(
        (r) =>
          r.exerciseId === instance.exercise.id && r.exerciseVersion === instance.exercise.version,
      )?.e1rm?.e1rmKg ?? null
    );
  }, [sessions, workout, instance]);
  const preview = instance ? draftPreview(draft, instance, unit) : null;
  const e1rm = preview && instance ? epley(preview, instance.exercise) : null;
  return best !== null && e1rm !== null && e1rm > best ? e1rm : null;
}

export function LoggerView({
  member,
  sessionId,
  nav,
}: {
  member: LoggerMember;
  sessionId: string;
  nav: LoggerNav;
}) {
  const { store, profile, data, offline, syncing } = member;
  probeMark('render.logger');
  const { theme } = useTheme();
  const unit = profile.weightUnit;
  const workout = data.sessions.find((s) => s.id === sessionId);
  const opening = () => resumeIndex(workout, (id) => store.nextInstance(sessionId, id));
  const [index, setIndex] = useState(opening);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [actions, setActions] = useState(false);
  const [list, setList] = useState(false);
  const [failed, setFailed] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  // AP-3: the exercise whose next set is to be marked as its all-out set.
  const [topSetFor, setTopSetFor] = useState<string | null>(null);
  const [logged, setLogged] = useState<LoggedSummary | null>(null);
  const [celebration, setCelebration] = useState<{ record: LiveRecord; exercise: Exercise } | null>(
    null,
  );
  const celebrated = useRef(new Set<string>());
  useFollowSwap(workout?.instances, index, setIndex, opening);
  const instance = workout?.instances[index];
  const liveSets = workout && instance ? liveSetsOf(workout, instance.id) : [];
  const draftKey = `${instance?.id ?? ''}:${liveSets.length}`;
  const prior =
    workout && instance
      ? previousPerformance(data.sessions, instance.exercise, workout.startedAt)
      : null;
  const restClock = useClockAt(workout?.restDeadline);
  const fresh = () =>
    instance
      ? draftFrom(prefillFor(instance, liveSets, prior), unit)
      : draftFrom({ loadKg: null, reps: null, durationSeconds: null, distanceMetres: null }, unit);
  const [edited, setEdited] = useState<{ key: string; draft: SetDraft } | null>(null);
  const draft = edited?.key === draftKey ? edited.draft : fresh();
  // The newest draft, written by every edit before React renders it, so Log set never acts on a render the member has already typed past.
  const latestDraft = useRef(draft);
  // Brought in line with what React rendered after every commit (a new prefill, a different exercise), before the next tap.
  useLayoutEffect(() => {
    latestDraft.current = draft;
  });
  const editDraft = (update: (current: SetDraft) => SetDraft) => {
    const next = update(latestDraft.current);
    latestDraft.current = next;
    setEdited({ key: draftKey, draft: next });
    clearProblem();
  };
  const pace = usePace(data.sessions, workout, instance, draft, unit);

  useEffect(() => {
    if (!justSaved) return undefined;
    const timer = setTimeout(() => setJustSaved(false), DURABLE_NOTE_MS);
    return () => clearTimeout(timer);
  }, [justSaved]);

  const { commit, problem, justCommitted, markFooterChange, clearProblem } = useSetCommit({
    store,
    workout: workout ?? ({ id: sessionId } as WorkoutSession),
    instance,
    readDraft: () => latestDraft.current,
    unit,
    onDurable: (setId) => {
      probeMark('onDurable.start');
      const latest = store.getSnapshot().data;
      const current = latest.sessions.find((s) => s.id === sessionId);
      const saved = current?.sets.find((s) => s.id === setId);
      if (!current || !saved || !instance) return;
      const record = liveRecord(latest.sessions, current, saved.id);
      const loggedAt = liveSetsOf(current, instance.id).findIndex((s) => s.id === saved.id) + 1;
      setLogged({
        number: loggedAt,
        value: setValueText(saved, instance.exercise, unit),
        e1rmKg: epley(saved, instance.exercise),
        record,
      });
      setJustSaved(true);
      if (topSetFor === instance.id && (saved.type === 'working' || saved.type === 'failure')) {
        setTopSetFor(null);
        void store
          .updateWorkout(sessionId, (s) => markTopSet(s, instance.id, saved.id))
          .catch(() => setFailed(true));
      }
      if (record?.celebrate && !celebrated.current.has(saved.id)) {
        celebrated.current.add(saved.id);
        setCelebration({ record, exercise: instance.exercise });
        signalMoment('personalRecord', t('recordNew'));
      } else signalMoment('setLogged', t('setLogged'));
      // After a warm-up the member stays for the set it was for.
      const next = saved.type === 'warmup' ? null : store.nextInstance(sessionId, instance.id);
      const nextIndex = next ? current.instances.findIndex((i) => i.id === next) : -1;
      if (nextIndex >= 0) setIndex(nextIndex);
      void store.sync(AUTO_SYNC);
      probeMark('onDurable.end');
    },
  });

  useRestEnd(workout, restClock, index, setIndex, markFooterChange);

  // A discarded workout is gone for the member: it is never shown as a finished one.
  if (!workout || workout.status === 'discarded')
    return (
      <Screen>
        <Header title={t('notFound')} back />
      </Screen>
    );

  const run = (action: () => Promise<unknown>) => {
    setFailed(false);
    void action()
      .then(() => {
        void store.sync(AUTO_SYNC);
      })
      .catch(() => setFailed(true));
  };
  const review = store.reviewItems().some((item) => item.entityId === workout.id);

  if (workout.deletedAt)
    return (
      <Screen>
        <Header title={t('workoutDeleted')} />
        <UndoDelete
          deletedAt={workout.deletedAt}
          onUndo={() => run(() => store.deleteWorkout(workout.id, true))}
        />
        <AppButton label={t('done')} variant="secondary" onPress={nav.toHistory} />
        {failed && <AppText tone="error">{t('loggerActionFailed')}</AppText>}
      </Screen>
    );

  if (workout.status !== 'in_progress')
    return (
      <>
        <WorkoutComplete
          workout={workout}
          sessions={data.sessions}
          unit={unit}
          onDone={nav.toToday}
          onEditSet={(s: PerformedSet) => nav.toEditSet(s.id)}
          onDelete={() => setConfirm('delete')}
        />
        <DeleteWorkoutDialog
          visible={confirm === 'delete'}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            run(() => store.deleteWorkout(workout.id));
          }}
        />
      </>
    );

  if (celebration)
    return (
      <RecordCelebration
        record={celebration.record}
        exercise={celebration.exercise}
        unit={unit}
        onContinue={() => {
          if (!justCommitted()) setCelebration(null);
        }}
      />
    );

  const rest = restState(workout, restClock);
  const progress = setProgress(workout);
  const next = upNext(workout, index);
  const done = instance ? exerciseDone(workout, instance) : false;
  const ahead = done ? nextToDo(workout, index) : null;
  const line = syncLine(workout, { offline, syncing, justSaved, review });
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <IconButton icon="expand_more" label={t('back')} onPress={nav.back} />
      <View style={{ flex: 1 }}>
        <AppText variant="titleMedium" accessibilityRole="header" numberOfLines={1}>
          {workout.name}
        </AppText>
        <AppText variant="bodySmall" tone="muted">
          {workout.instances.length
            ? tf(rest ? 'loggerExerciseOfResting' : 'loggerExerciseOf', {
                current: formatNumber(index + 1),
                total: formatNumber(workout.instances.length),
              })
            : t('loggerNoExercises')}
        </AppText>
      </View>
      <ElapsedChip workout={workout} />
      <IconButton
        icon="more_vert"
        label={t('loggerMoreActions')}
        onPress={() => setActions(true)}
      />
    </View>
  );
  const footer = rest ? (
    <AppButton
      label={t(ahead ? 'loggerEndRestNext' : done ? 'loggerEndRestDone' : 'loggerEndRest')}
      size="logger"
      onPress={() => {
        if (justCommitted()) return;
        probeMark('endRest.press');
        markFooterChange();
        // The planned sets are done, so the next set belongs to the next exercise.
        if (ahead) setIndex(ahead.index);
        run(() => store.adjustRest(workout.id, null));
      }}
    />
  ) : instance ? (
    <>
      {problem && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t(problem)}
        </AppText>
      )}
      <AppButton label={t('logSet')} icon="check" size="logger" onPress={commit as () => void} />
    </>
  ) : undefined;
  const hasSets = workout.sets.some((s) => !s.deletedAt);
  const nextPreview = instance ? draftPreview(draft, instance, unit) : null;
  const restNext: RestNext = done
    ? {
        kind: 'exercise',
        label: t(ahead ? 'loggerNextExercise' : 'loggerPlanDone'),
        value: ahead?.name ?? null,
      }
    : {
        kind: 'set',
        label: tf('loggerNextSet', { n: formatNumber(liveSets.length + 1) }),
        value: nextPreview && instance ? setValueText(nextPreview, instance.exercise, unit) : null,
      };

  return (
    <LoggerFrame header={header} footer={footer}>
      {/* Everything down to the dials is one tight group: set 1 of a plan fits a 360 x 800 screen without scrolling. */}
      <View style={{ gap: theme.spacing.sm }}>
        <WavyProgress
          variant="linear"
          value={progress.total ? progress.done / progress.total : 0}
          label={t('loggerProgress')}
          valueText={tf('loggerProgressValue', {
            done: formatNumber(progress.done),
            total: formatNumber(progress.total),
          })}
        />
        {workout.instances.length > 1 && (
          <ExerciseRow workout={workout} index={index} onSelect={setIndex} />
        )}
        {rest && logged && <LoggedBanner logged={logged} unit={unit} />}
        {instance ? (
          <>
            {!rest && <ExerciseHero instance={instance} />}
            <SetChips
              workout={workout}
              instance={instance}
              unit={unit}
              current={!rest}
              onEdit={(s) => nav.toEditSet(s.id)}
            />
            {done && !rest && (
              <DoneNote
                sets={liveSets.length}
                ahead={ahead?.name ?? null}
                onAhead={() => (ahead ? setIndex(ahead.index) : setConfirm('finish'))}
              />
            )}
            {/* While resting, only an exercise not yet started still has its answer to give. */}
            {(!rest || done || canAnswer(workout, instance.id)) && (
              <TargetCard
                workout={workout}
                instance={instance}
                unit={unit}
                done={done}
                topSetArmed={topSetFor === instance.id}
                onAnswer={(decision) => {
                  // The dials show the answer's numbers, not an edit made before it.
                  setEdited(null);
                  run(() =>
                    store.updateWorkout(workout.id, (s) => answerTarget(s, instance.id, decision)),
                  );
                }}
                onStep={(step) =>
                  run(() =>
                    store.updateWorkout(workout.id, (s) =>
                      confirmStep(s, instance.id, step, unit, data.sessions),
                    ),
                  )
                }
                onArmTopSet={() => setTopSetFor(topSetFor === instance.id ? null : instance.id)}
                onMarkTopSet={(setId) =>
                  run(() =>
                    store.updateWorkout(workout.id, (s) => markTopSet(s, instance.id, setId)),
                  )
                }
              />
            )}
            {rest ? (
              <RestPanel
                deadlineMs={Date.parse(workout.restDeadline ?? '')}
                total={restTotal(workout) ?? 0}
                next={restNext}
                onAdjust={(s) => run(() => store.adjustRest(workout.id, s))}
              />
            ) : (
              <SetPad
                instance={instance}
                draft={draft}
                onEdit={editDraft}
                unit={unit}
                prior={prior ? { sets: prior.sets, localDate: prior.session.localDate } : null}
                today={workout.localDate}
                started={liveSets.length > 0}
                recordPace={pace}
              />
            )}
          </>
        ) : (
          <Card>
            <AppText>{t('loggerChooseExercise')}</AppText>
            <AppButton label={t('addExercise')} variant="secondary" onPress={nav.toAddExercise} />
          </Card>
        )}
      </View>
      {failed && <AppText tone="error">{t('loggerActionFailed')}</AppText>}
      {/* The rest panel already names the next exercise once this one is done. */}
      {next && !(rest && ahead) && (
        <ListRow
          title={t('loggerUpNext')}
          supporting={
            next.sets
              ? tf('loggerUpNextValue', {
                  name: next.name,
                  sets: formatCount('setCount', next.sets),
                })
              : next.name
          }
          onPress={() => setIndex(next.index)}
        />
      )}
      {instance && (
        <AppButton
          label={t('addExercise')}
          icon="add"
          variant="secondary"
          onPress={nav.toAddExercise}
        />
      )}
      <AppButton
        label={t('finishWorkout')}
        variant="secondary"
        disabled={!hasSets}
        onPress={() => setConfirm('finish')}
      />
      {!hasSets && (
        <AppText variant="caption" tone="muted">
          {t('loggerFinishNeedsSet')}
        </AppText>
      )}
      {review && hasSets && (
        <AppText testID="finish-review-note" variant="caption" tone="muted">
          {t('loggerFinishReviewNote')}
        </AppText>
      )}
      {/* With nothing logged there is nothing to call saved. */}
      {(hasSets || line !== 'synced') && <SyncLineView line={line} onReview={nav.toSync} />}
      <Sheet
        visible={actions}
        title={t('loggerMoreActions')}
        closeLabel={t('close')}
        onDismiss={() => setActions(false)}
      >
        <ListRow
          title={t('trainSessionList')}
          onPress={() => {
            setActions(false);
            setList(true);
          }}
        />
        <ListRow
          title={t('addExercise')}
          onPress={() => {
            setActions(false);
            nav.toAddExercise();
          }}
        />
        <ListRow
          title={t(workout.pauses.at(-1)?.endedAt === null ? 'resume' : 'pause')}
          onPress={() => {
            setActions(false);
            run(() => togglePause(store, workout));
          }}
        />
        <ListRow
          title={t('plateCalculator')}
          onPress={() => {
            setActions(false);
            nav.toPlates();
          }}
        />
        <ListRow
          title={t('discardWorkout')}
          onPress={() => {
            setActions(false);
            setConfirm('discard');
          }}
        />
      </Sheet>
      <SessionListSheet
        visible={list}
        workout={workout}
        index={index}
        onSelect={setIndex}
        onSwap={(instanceId) => {
          setList(false);
          nav.toSwap?.(instanceId);
        }}
        onChange={async (change) => {
          const before = workout;
          await store.updateWorkout(workout.id, change);
          const after = store.getSnapshot().data.sessions.find((s) => s.id === workout.id);
          if (after) setIndex(indexAfter(before, after, index));
          await store.sync(AUTO_SYNC);
        }}
        onDismiss={() => setList(false)}
      />
      <FinishSheet
        visible={confirm === 'finish'}
        sets={workout.sets.filter((s) => !s.deletedAt).length}
        left={progress.total - progress.done}
        onCancel={() => setConfirm(null)}
        onConfirm={(notes) => {
          setConfirm(null);
          run(() => store.finishWorkout(workout.id, false, notes));
        }}
      />
      <DiscardWorkoutDialog
        visible={confirm === 'discard'}
        workout={workout}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          run(async () => {
            await store.finishWorkout(workout.id, true);
            nav.toToday();
          });
        }}
      />
    </LoggerFrame>
  );
}

/** The workout clock. It owns the once-a-second tick, so only this chip re-renders each second. */
function ElapsedChip({ workout }: { workout: WorkoutSession }) {
  const { theme } = useTheme();
  const now = useTick();
  const elapsed = clockText(
    Math.floor((now - Date.parse(workout.startedAt)) / 1000) - pausedSeconds(workout, now),
  );
  return (
    <View
      accessible
      accessibilityLabel={tf('loggerElapsed', { time: elapsed })}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.md,
        minHeight: theme.dimensions.touchTarget,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors.surfaceHigh,
      }}
    >
      <AppText variant="numberXS">{elapsed}</AppText>
    </View>
  );
}

/** Undo for a deleted workout, shown for ten seconds; it owns its clock so the window can close by itself. */
function UndoDelete({ deletedAt, onUndo }: { deletedAt: string; onUndo: () => void }) {
  const now = useTick();
  return now - Date.parse(deletedAt) <= UNDO_DELETE_MS ? (
    <AppButton label={t('undo')} onPress={onUndo} />
  ) : null;
}

function pausedSeconds(workout: WorkoutSession, now: number) {
  return Math.floor(
    workout.pauses.reduce(
      (sum, p) =>
        sum + Math.max(0, (p.endedAt ? Date.parse(p.endedAt) : now) - Date.parse(p.startedAt)),
      0,
    ) / 1000,
  );
}

function togglePause(store: MemberStore, workout: WorkoutSession) {
  return store.updateWorkout(workout.id, (s) => {
    const last = s.pauses.at(-1);
    const time = new Date().toISOString();
    return {
      ...s,
      pauses:
        last && !last.endedAt
          ? s.pauses.map((p, i) => (i === s.pauses.length - 1 ? { ...p, endedAt: time } : p))
          : [...s.pauses, { startedAt: time, endedAt: null }],
    };
  });
}
