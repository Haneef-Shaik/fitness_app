import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { performedSetSchema, validateSetForExercise, type PerformedSet } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { KG_PER_LB, labelWithUnit, t, weightFromKg } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, Field, StatePanel } from '@/ui';
import { draftToInput, type DraftProblem } from './logger/set-draft';
import { NotAvailable, TrainFrame } from './parts/TrainFrame';
import { ActionFailure, useAction } from './parts/use-action';

const TYPES = ['working', 'warmup', 'drop', 'failure'] as const;
const text = (v: number | null) => (v === null ? '' : String(v));
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;

/** F-04 edit a finished or running set. The load is shown and typed in the member's unit and kept in kilograms; the set keeps its time (PRD 8.1). */
export function EditSetScreen() {
  const { sessionId, setId } = useLocalSearchParams<{ sessionId: string; setId: string }>();
  const { data, profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const workout = data.sessions.find((s) => s.id === sessionId);
  const set = workout?.sets.find((s) => s.id === setId);
  const instance = workout?.instances.find((i) => i.id === set?.instanceId);
  const unit = profile.weightUnit;
  const shownLoad = set?.loadKg == null ? '' : String(round(weightFromKg(set.loadKg, unit), 2));
  const [form, setForm] = useState(() => ({
    reps: text(set?.reps ?? null),
    load: shownLoad,
    duration: text(set?.durationSeconds ?? null),
    distance: text(set?.distanceMetres ?? null),
    rpe: text(set?.rpe ?? null),
    rir: text(set?.rir ?? null),
    notes: set?.notes ?? '',
    type: (set?.type ?? 'working') as PerformedSet['type'],
  }));
  const [problem, setProblem] = useState<DraftProblem | null>(null);
  const [removed, setRemoved] = useState(false);
  if (!workout || !set || !instance) return <NotAvailable />;
  const lifts = instance.exercise.type === 'resistance' || instance.exercise.type === 'bodyweight';
  const assisted = instance.exercise.loadBasis === 'assistance';
  const timed = instance.exercise.type === 'timed' || instance.exercise.type === 'distance';
  const field = (key: keyof typeof form) => (v: string) => {
    setForm({ ...form, [key]: v });
    setProblem(null);
  };
  const save = () => {
    const checked = draftToInput(form, instance, unit);
    if (!checked.ok) return setProblem(checked.problem);
    const load = num(form.load);
    const next: PerformedSet = {
      ...set,
      reps: num(form.reps),
      // The field shows the load rounded to two places in the member's unit, so an untouched field keeps the stored kilograms.
      loadKg:
        form.load === shownLoad
          ? set.loadKg
          : load === null
            ? null
            : round(unit === 'lb' ? load * KG_PER_LB : load, 6),
      durationSeconds: num(form.duration),
      distanceMetres: num(form.distance),
      rpe: num(form.rpe),
      rir: num(form.rir),
      notes: form.notes,
      type: form.type,
    };
    try {
      performedSetSchema.parse(next);
      validateSetForExercise(next, instance.exercise);
    } catch {
      // The draft is right for the exercise, so what is left is a weight kept on a hold or a run.
      return setProblem('loggerCheckWeight');
    }
    setProblem(null);
    void run(async () => {
      await store.editSet(workout.id, next);
      void store.sync();
      router.back();
    });
  };
  const remove = (restore: boolean) =>
    run(async () => {
      await (restore
        ? store.deleteSet(workout.id, set.id, true)
        : store.deleteSet(workout.id, set.id));
      setRemoved(!restore);
      void store.sync();
    });
  if (removed || set.deletedAt)
    return (
      <TrainFrame title={t('trainSetEditTitle')}>
        <StatePanel
          kind="empty"
          title={t('trainSetRemoved')}
          action={{
            label: t('undo'),
            onPress: () => {
              void remove(true);
            },
          }}
        />
        <ActionFailure failure={failure} />
        <AppButton label={t('done')} onPress={() => router.back()} />
      </TrainFrame>
    );
  return (
    <TrainFrame title={`${t('trainSetEditTitle')} · ${instance.exercise.name}`}>
      {lifts && (
        <Field
          label={t('reps')}
          value={form.reps}
          onChangeText={field('reps')}
          inputMode="numeric"
        />
      )}
      {/* A hold or a run has no weight to ask for; one it was logged with stays editable. */}
      {(lifts || set.loadKg !== null) && (
        <Field
          label={labelWithUnit(t(assisted ? 'loggerAssistance' : 'load'), unit)}
          value={form.load}
          onChangeText={field('load')}
          inputMode="decimal"
        />
      )}
      {timed && (
        <Field
          label={t('durationSeconds')}
          value={form.duration}
          onChangeText={field('duration')}
          inputMode="numeric"
        />
      )}
      {instance.exercise.type === 'distance' && (
        <Field
          label={t('distanceMetres')}
          value={form.distance}
          onChangeText={field('distance')}
          inputMode="decimal"
        />
      )}
      <Field label={t('addRpe')} value={form.rpe} onChangeText={field('rpe')} inputMode="decimal" />
      <Field label={t('addRir')} value={form.rir} onChangeText={field('rir')} inputMode="numeric" />
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {TYPES.map((v) => (
          <Choice
            key={v}
            label={t(v)}
            selected={form.type === v}
            onPress={() => setForm({ ...form, type: v })}
          />
        ))}
      </View>
      <Field label={t('notes')} value={form.notes} multiline onChangeText={field('notes')} />
      {problem && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t(problem)}
        </AppText>
      )}
      <ActionFailure failure={failure} />
      <AppButton label={t('save')} loading={busy} onPress={save} />
      <AppButton
        label={t('trainSetRemove')}
        variant="secondary"
        disabled={busy}
        onPress={() => {
          void remove(false);
        }}
      />
    </TrainFrame>
  );
}
