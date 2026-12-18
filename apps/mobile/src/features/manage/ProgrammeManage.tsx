import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import type { Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { duplicateProgramme } from '@/features/training/programmes/programme-model';
import { ActionFailure, useAction } from '@/features/training/parts/use-action';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, Banner, Dialog } from '@/ui';
import { deleteProgramme } from './manage-commands';
import { ManageSheet, RenameSheet, type ManageKind } from './ManageSheet';
import { useDeleteFlow } from './use-delete-flow';

type Step = null | 'manage' | 'rename' | 'archive' | 'restore' | 'delete';

/** Rename, copy, archive, restore and delete for one programme (PRD 4.3, 6.2): a Manage button, one sheet, a confirmation for every loss. */
export function ProgrammeManage({ programme }: { programme: Programme }) {
  const { profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const del = useDeleteFlow();
  const [step, setStep] = useState<Step>(null);
  const actions: ManageKind[] = programme.archived
    ? ['restore', 'delete']
    : ['rename', 'duplicate', 'archive', 'delete'];
  const leave = () => router.replace('/programmes');
  const afterSync = (work: () => Promise<unknown>, to?: () => void) =>
    run(async () => {
      await work();
      void store.sync();
      to?.();
    });
  const pick = (action: ManageKind) => {
    if (action === 'duplicate') {
      setStep(null);
      const copy = duplicateProgramme(programme, Crypto.randomUUID, '');
      const named = { ...copy, name: tf('manageCopyName', { name: programme.name }) };
      void afterSync(
        () => store.saveProgramme(named),
        () => router.replace({ pathname: '/programme/[id]', params: { id: named.id } }),
      );
      return;
    }
    setStep(action);
  };
  const confirmArchive = () => {
    setStep(null);
    void afterSync(() => store.archiveProgramme(programme.id), leave);
  };
  const confirmRestore = () => {
    setStep(null);
    void afterSync(() => store.restoreProgramme(programme.id), leave);
  };
  const confirmDelete = () => {
    setStep(null);
    void del.confirm(
      (operationId) =>
        store.onlineDelete(() =>
          deleteProgramme(programme, profile.id, { operationId }).then(() => undefined),
        ),
      leave,
    );
  };
  return (
    <View style={{ gap: theme.spacing.md }}>
      {del.inUse && (
        <>
          <Banner kind="warning" message={t('manageInUseProgramme')} />
          {!programme.archived && (
            <AppButton
              label={t('manageArchiveInstead')}
              variant="secondary"
              onPress={() => {
                del.clearInUse();
                confirmArchive();
              }}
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
        name={programme.name}
        actions={actions}
        onPick={pick}
        onDismiss={() => setStep(null)}
      />
      {step === 'rename' && (
        <RenameSheet
          visible
          currentName={programme.name}
          onDismiss={() => setStep(null)}
          onSave={(name) => {
            setStep(null);
            void afterSync(() => store.saveProgramme({ ...programme, name }));
          }}
        />
      )}
      <Dialog
        visible={step === 'archive'}
        title={t('trainProgArchiveTitle')}
        message={t('trainProgArchiveBody')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={confirmArchive}
      />
      <Dialog
        visible={step === 'restore'}
        title={t('trainProgRestoreTitle')}
        message={t('trainProgRestoreBody')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={confirmRestore}
      />
      <Dialog
        visible={step === 'delete'}
        title={t('manageDeleteProgrammeTitle')}
        message={tf('manageDeleteProgrammeBody', { name: programme.name })}
        confirmLabel={t('manageDeleteConfirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={confirmDelete}
      />
    </View>
  );
}
