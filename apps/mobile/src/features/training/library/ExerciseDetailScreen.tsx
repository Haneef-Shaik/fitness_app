import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { previousPerformance, trainingRecords, type Exercise } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Dialog } from '@/ui';
import { Ink } from '../parts/Ink';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { archiveExercise } from './exercise-commands';
import { latestVersions } from './library-model';

export const basisNoteKey = {
  total: 'trainBasisTotalNote',
  per_hand: 'trainBasisPerHandNote',
  assistance: 'trainBasisAssistanceNote',
  none: 'trainBasisNoneNote',
} as const;
export const typeKey = {
  resistance: 'trainTypeResistance',
  bodyweight: 'trainTypeBodyweight',
  timed: 'trainTypeTimed',
  distance: 'trainTypeDistance',
} as const;

function Muscles({ label, list }: { label: string; list: readonly string[] }) {
  const { theme } = useTheme();
  if (!list.length) return null;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="label" tone="muted">
        {label}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {list.map((m) => (
          <Chip key={m} label={m} tone="tonal" />
        ))}
      </View>
    </View>
  );
}

/** D-02 exercise detail: what it is, how its load counts, instructions, and the member's own best and last time. */
export function ExerciseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, profile, store, operations } = useMember();
  void operations;
  const router = useRouter();
  const { run, failure } = useAction();
  const [confirm, setConfirm] = useState(false);
  const operationId = useRef(Crypto.randomUUID());
  const exercise: Exercise | undefined = latestVersions(data.exercises).find((e) => e.id === id);
  if (!exercise) return <NotAvailable />;
  const own = exercise.ownerId === profile.id;
  const best = trainingRecords(data.sessions).find((r) => r.exerciseId === exercise.id);
  const last = previousPerformance(data.sessions, exercise, new Date().toISOString());
  const archiveNow = () => {
    setConfirm(false);
    void run(async () => {
      await archiveExercise(exercise, profile.id, !exercise.archived, {
        operationId: operationId.current,
      });
      operationId.current = Crypto.randomUUID();
      await store.sync();
      router.back();
    });
  };
  return (
    <TrainFrame
      title={exercise.name}
      {...(own && !exercise.archived
        ? {
            action: t('edit'),
            onAction: () => router.push({ pathname: '/exercise-new', params: { id: exercise.id } }),
          }
        : {})}
    >
      {exercise.archived && <Banner kind="info" message={t('trainDetailArchivedBanner')} />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label={exercise.equipment} tone="neutral" />
        <Chip label={t(typeKey[exercise.type])} tone="neutral" />
      </View>
      <Muscles label={t('trainDetailPrimary')} list={exercise.primaryMuscles} />
      <Muscles label={t('trainDetailSecondary')} list={exercise.secondaryMuscles} />
      <Card>
        <AppText variant="label" tone="muted">
          {t('trainEditorBasis')}
        </AppText>
        <AppText>{t(basisNoteKey[exercise.loadBasis])}</AppText>
      </Card>
      <AppText>
        {exercise.instructions.trim() ? exercise.instructions : t('trainDetailNoInstructions')}
      </AppText>
      <Muscles label={t('trainDetailAliases')} list={exercise.aliases} />
      <Card tone="tonal">
        {best?.e1rm ? (
          <Ink on="tonal" variant="titleMedium">
            {tf('trainDetailBest', { value: formatMeasure(best.e1rm.e1rmKg, profile.weightUnit) })}
          </Ink>
        ) : best?.maxLoad ? (
          <Ink on="tonal" variant="titleMedium">
            {tf('trainDetailBestLoad', {
              value: formatMeasure(best.maxLoad.loadKg, profile.weightUnit),
            })}
          </Ink>
        ) : (
          <Ink on="tonal">{t('trainDetailNever')}</Ink>
        )}
        {last && (
          <Ink on="tonal">
            {tf('trainDetailLast', { date: formatDate(last.session.localDate) })}
          </Ink>
        )}
      </Card>
      {!own && (
        <AppText variant="caption" tone="muted">
          {t('trainDetailCatalogue')}
        </AppText>
      )}
      <ActionFailure failure={failure} />
      {own && (
        <AppButton
          label={t(exercise.archived ? 'restore' : 'archive')}
          variant="secondary"
          onPress={() => setConfirm(true)}
        />
      )}
      <Dialog
        visible={confirm}
        title={t(exercise.archived ? 'trainDetailRestoreTitle' : 'trainDetailArchiveTitle')}
        message={t(exercise.archived ? 'trainDetailRestoreBody' : 'trainDetailArchiveBody')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setConfirm(false)}
        onConfirm={archiveNow}
      />
    </TrainFrame>
  );
}
