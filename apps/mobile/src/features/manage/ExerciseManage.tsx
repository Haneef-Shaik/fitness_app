import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Exercise } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { archiveExercise, saveExercise } from '@/features/training/library/exercise-commands';
import { ActionFailure, useAction } from '@/features/training/parts/use-action';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, Banner, Dialog } from '@/ui';
import { deleteExercise } from './manage-commands';
import { ManageSheet, RenameSheet, type ManageKind } from './ManageSheet';
import { latestVersions } from '@/features/training/library/library-model';
import { findSimilarExercise } from './similar-name';
import { useDeleteFlow } from './use-delete-flow';
import { useOperationId } from './use-operation-id';

type Step = null | 'manage' | 'rename' | 'archive' | 'restore' | 'delete';

/**
 * Rename, copy, archive, restore and delete for one of the member's own exercises (PRD 4.3, 6.1). A rename is a new version, as any
 * edit is, so old workouts keep the name they used. Delete works only for an exercise nothing uses; the server says so.
 */
export function ExerciseManage({ exercise }: { exercise: Exercise }) {
  const { data, profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const del = useDeleteFlow();
  const [step, setStep] = useState<Step>(null);
  // Kept across a failed write so Try again replays it and never writes twice (a different input gets its own id).
  const writeOp = useOperationId();
  const actions: ManageKind[] = exercise.archived
    ? ['restore', 'delete']
    : ['rename', 'duplicate', 'archive', 'delete'];
  const setArchived = (archived: boolean) => {
    setStep(null);
    del.clearInUse();
    void run(async () => {
      await store.onlineWrite(() =>
        archiveExercise(exercise, profile.id, archived, {
          operationId: writeOp.idFor(`archive:${archived}`),
        }),
      );
      writeOp.settled();
      router.back();
    });
  };
  const rename = (name: string) => {
    setStep(null);
    void run(async () => {
      await store.onlineWrite(() =>
        saveExercise({ ...exercise, name, version: exercise.version + 1 }, profile.id, {
          baseRevision: exercise.version,
          operationId: writeOp.idFor(`rename:${name}`),
        }),
      );
      writeOp.settled();
    });
  };
  const confirmDelete = () => {
    setStep(null);
    void del.confirm(
      (operationId) =>
        store.onlineDelete(() =>
          deleteExercise(exercise, profile.id, { operationId }).then(() => undefined),
        ),
      () => router.back(),
    );
  };
  return (
    <View style={{ gap: theme.spacing.md }}>
      {del.inUse && (
        <>
          <Banner kind="warning" message={t('manageInUseExercise')} />
          {!exercise.archived && (
            <AppButton
              label={t('manageArchiveInstead')}
              variant="secondary"
              onPress={() => setArchived(true)}
            />
          )}
        </>
      )}
      <ActionFailure failure={failure ?? del.failure} />
      <AppButton
        label={t('manageButton')}
        icon="more_vert"
        variant="secondary"
        disabled={busy || del.busy}
        onPress={() => setStep('manage')}
      />
      <ManageSheet
        visible={step === 'manage'}
        name={exercise.name}
        actions={actions}
        onPick={(action) => {
          if (action === 'duplicate') {
            setStep(null);
            router.push({ pathname: '/exercise-new', params: { copyOf: exercise.id } });
          } else setStep(action);
        }}
        onDismiss={() => setStep(null)}
      />
      {step === 'rename' && (
        <RenameSheet
          visible
          currentName={exercise.name}
          onDismiss={() => setStep(null)}
          onSave={rename}
          findSimilar={(typed) =>
            findSimilarExercise(typed, latestVersions(data.exercises), exercise.id)
          }
          onOpenSimilar={(other) => {
            setStep(null);
            router.push({ pathname: '/exercise-detail', params: { id: other.id } });
          }}
        />
      )}
      <Dialog
        visible={step === 'archive'}
        title={t('manageArchiveExerciseTitle')}
        message={tf('manageArchiveExerciseBody', { name: exercise.name })}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={() => setArchived(true)}
      />
      <Dialog
        visible={step === 'restore'}
        title={t('trainDetailRestoreTitle')}
        message={t('trainDetailRestoreBody')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={() => setArchived(false)}
      />
      <Dialog
        visible={step === 'delete'}
        title={t('manageDeleteExerciseTitle')}
        message={tf('manageDeleteExerciseBody', { name: exercise.name })}
        confirmLabel={t('manageDeleteConfirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={confirmDelete}
      />
    </View>
  );
}
