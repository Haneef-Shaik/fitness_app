import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { exerciseDraftSchema, type Exercise } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Choice, Field, Sheet } from '@/ui';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { saveExercise } from './exercise-commands';
import { latestVersions } from './library-model';
import { findSimilarExercise } from '@/features/manage/similar-name';
import { SimilarNotice } from '@/features/manage/SimilarNotice';

/** Muscle names as the catalogue stores them (data, not translated copy). */
const MUSCLES = [
  'Chest',
  'Back',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Forearms',
  'Quads',
  'Hamstrings',
  'Glutes',
  'Calves',
  'Core',
  'Full body',
] as const;
const TYPES = [
  ['resistance', 'trainTypeResistance'],
  ['bodyweight', 'trainTypeBodyweight'],
  ['timed', 'trainTypeTimed'],
  ['distance', 'trainTypeDistance'],
] as const;
const BASES = [
  ['total', 'trainBasisTotal'],
  ['per_hand', 'trainBasisPerHand'],
  ['assistance', 'trainBasisAssistance'],
  ['none', 'trainBasisNone'],
] as const;
const toggle = (list: readonly string[], v: string) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

/** D-03 custom exercise and D-04 muscles: create one, or edit your own as a new version (PRD 6.1). The catalogue is read-only. */
export function ExerciseEditorScreen() {
  const { id, copyOf } = useLocalSearchParams<{ id?: string; copyOf?: string }>();
  const { data, profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const all = latestVersions(data.exercises);
  const existing = id ? all.find((e) => e.id === id) : undefined;
  // A copy starts from one of the member's own exercises, as a new exercise with its own id (AP-1).
  const source =
    !id && copyOf ? all.find((e) => e.id === copyOf && e.ownerId === profile.id) : undefined;
  const seed = existing ?? source;
  const [form, setForm] = useState(() => ({
    name: source ? tf('manageCopyName', { name: source.name }) : (existing?.name ?? ''),
    equipment: seed?.equipment ?? '',
    type: seed?.type ?? ('resistance' as Exercise['type']),
    basis: seed?.loadBasis ?? ('total' as Exercise['loadBasis']),
    primary: seed?.primaryMuscles ?? ([] as readonly string[]),
    secondary: seed?.secondaryMuscles ?? ([] as readonly string[]),
    aliases: seed?.aliases.join(', ') ?? '',
    instructions: seed?.instructions ?? '',
  }));
  const [sheet, setSheet] = useState(false);
  const [secondary, setSecondary] = useState(false);
  const [tried, setTried] = useState(false);
  const [tooLong, setTooLong] = useState(false);
  const sent = useRef('');
  // The id of the write is kept across a failed save, so Try again replays it and never saves twice.
  const operationId = useRef(Crypto.randomUUID());
  const newId = useRef(Crypto.randomUUID());
  if (id && (!existing || existing.ownerId !== profile.id)) return <NotAvailable />;
  const similar = findSimilarExercise(form.name, all, id ?? null);
  const problem =
    form.name.trim() === ''
      ? 'trainEditorNameNeeded'
      : form.equipment.trim() === ''
        ? 'trainEditorEquipmentNeeded'
        : form.primary.length === 0
          ? 'trainEditorMuscleNeeded'
          : null;
  const save = () => {
    if (problem) return setTried(true);
    const aliases = form.aliases
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    const parsed = exerciseDraftSchema.safeParse({
      id: existing?.id ?? newId.current,
      name: form.name.trim(),
      type: form.type,
      loadBasis: form.basis,
      multiplier: form.basis === 'per_hand' ? 2 : 1,
      equipment: form.equipment.trim(),
      primaryMuscles: [...form.primary],
      secondaryMuscles: form.secondary.filter((m) => !form.primary.includes(m)),
      instructions: form.instructions,
      aliases,
    });
    if (!parsed.success) return setTooLong(true);
    setTooLong(false);
    const draft = parsed.data;
    const exercise: Exercise = {
      ...draft,
      version: (existing?.version ?? 0) + 1,
      ownerId: profile.id,
      archived: false,
    };
    // A retry after a lost reply keeps its operation id so the server replays it; an edited form is a different request.
    const fingerprint = JSON.stringify(exercise);
    if (sent.current !== '' && sent.current !== fingerprint)
      operationId.current = Crypto.randomUUID();
    sent.current = fingerprint;
    void run(async () => {
      await store.onlineWrite(() =>
        saveExercise(exercise, profile.id, {
          baseRevision: existing?.version ?? 0,
          operationId: operationId.current,
        }),
      );
      router.back();
    });
  };
  const err = (key: 'trainEditorNameNeeded' | 'trainEditorEquipmentNeeded') =>
    tried && problem === key ? { error: t(key) } : {};
  return (
    <TrainFrame title={t(existing ? 'trainEditorEdit' : 'customExercise')}>
      {existing && (
        <AppText variant="caption" tone="muted">
          {t('trainEditorEditNote')}
        </AppText>
      )}
      <Field
        label={t('exerciseName')}
        value={form.name}
        onChangeText={(name) => setForm({ ...form, name })}
        maxLength={100}
        {...err('trainEditorNameNeeded')}
      />
      {similar && (
        <SimilarNotice
          similar={similar}
          onOpen={() =>
            router.push({ pathname: '/exercise-detail', params: { id: similar.exercise.id } })
          }
        />
      )}
      <Field
        label={t('equipment')}
        value={form.equipment}
        onChangeText={(equipment) => setForm({ ...form, equipment })}
        maxLength={100}
        {...err('trainEditorEquipmentNeeded')}
      />
      <AppText variant="label">{t('trainEditorType')}</AppText>
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {TYPES.map(([v, key]) => (
          <Choice
            key={v}
            label={t(key)}
            selected={form.type === v}
            onPress={() => setForm({ ...form, type: v })}
          />
        ))}
      </View>
      <AppText variant="label">{t('trainEditorBasis')}</AppText>
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {BASES.map(([v, key]) => (
          <Choice
            key={v}
            label={t(key)}
            selected={form.basis === v}
            onPress={() => setForm({ ...form, basis: v })}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {form.primary.map((m) => (
          <Chip key={m} label={m} tone="accent" />
        ))}
        {form.secondary.map((m) => (
          <Chip key={`s-${m}`} label={m} tone="tonal" />
        ))}
      </View>
      {tooLong && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t('trainEditorTooLong')}
        </AppText>
      )}
      {tried && problem === 'trainEditorMuscleNeeded' && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t(problem)}
        </AppText>
      )}
      <AppButton
        label={t('trainEditorMuscles')}
        variant="secondary"
        onPress={() => setSheet(true)}
      />
      <Field
        label={t('trainEditorAliases')}
        value={form.aliases}
        onChangeText={(aliases) => setForm({ ...form, aliases })}
      />
      <Field
        label={t('notes')}
        value={form.instructions}
        multiline
        onChangeText={(instructions) => setForm({ ...form, instructions })}
      />
      <ActionFailure failure={failure} />
      <AppButton label={t('save')} loading={busy} onPress={save} />
      <Sheet
        visible={sheet}
        title={t('trainEditorMuscles')}
        closeLabel={t('close')}
        onDismiss={() => setSheet(false)}
      >
        <View style={{ gap: theme.spacing.md }}>
          <AppText variant="label">{t('trainEditorPrimary')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
            {MUSCLES.map((m) => (
              <Chip
                key={m}
                label={m}
                tone="neutral"
                selected={form.primary.includes(m)}
                onPress={() => setForm({ ...form, primary: toggle(form.primary, m) })}
              />
            ))}
          </View>
          <Chip
            label={t('trainEditorSecondary')}
            tone="streak"
            selected={secondary}
            onPress={() => setSecondary(!secondary)}
          />
          {secondary && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
              {MUSCLES.filter((m) => !form.primary.includes(m)).map((m) => (
                <Chip
                  key={`s-${m}`}
                  label={m}
                  tone="neutral"
                  selected={form.secondary.includes(m)}
                  onPress={() => setForm({ ...form, secondary: toggle(form.secondary, m) })}
                />
              ))}
            </View>
          )}
          <AppButton label={t('trainEditDone')} onPress={() => setSheet(false)} />
        </View>
      </Sheet>
    </TrainFrame>
  );
}
