import { useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { isArchivedDay, type PlanDay, type Programme } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { duplicateDay, removeDay, updateDay } from '@/features/training/programmes/programme-model';
import { ActionFailure, useAction } from '@/features/training/parts/use-action';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { Dialog, Icon } from '@/ui';
import { ManageSheet, RenameSheet, type ManageKind } from './ManageSheet';

type Step = null | 'manage' | 'rename' | 'archive' | 'restore' | 'delete';

/**
 * Rename, copy, archive, restore and delete for one plan day. Rename, copy and delete save the whole programme through the
 * durable outbox; archive and restore are their own commands, so the server cancels the day's future planned days (PRD 6.2).
 * An archived day can only be restored or deleted: it is not edited.
 */
export function DayManage({ programme, day }: { programme: Programme; day: PlanDay }) {
  const { store } = useMember();
  const { theme } = useTheme();
  const { run, failure } = useAction();
  const [step, setStep] = useState<Step>(null);
  const archived = isArchivedDay(day);
  const actions: ManageKind[] = archived
    ? ['restore', 'delete']
    : ['rename', 'duplicate', 'archive', 'delete'];
  const done = (work: () => Promise<unknown>) =>
    run(async () => {
      await work();
      void store.sync();
    });
  const pick = (action: ManageKind) => {
    if (action !== 'duplicate') return setStep(action);
    setStep(null);
    void done(() =>
      store.saveProgramme(
        duplicateDay(
          programme,
          day.id,
          Crypto.randomUUID,
          tf('manageDayDuplicateSuffix', { name: day.name }),
        ),
      ),
    );
  };
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tf('manageDayLabel', { name: day.name })}
        onPress={() => setStep('manage')}
        style={{
          minHeight: theme.dimensions.touchTarget,
          minWidth: theme.dimensions.touchTarget,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="more_vert" role="onSurfaceVariant" />
      </Pressable>
      <ManageSheet
        visible={step === 'manage'}
        name={day.name}
        actions={actions}
        onPick={pick}
        onDismiss={() => setStep(null)}
      />
      {step === 'rename' && (
        <RenameSheet
          visible
          currentName={day.name}
          onDismiss={() => setStep(null)}
          onSave={(name) => {
            setStep(null);
            void done(() => store.saveProgramme(updateDay(programme, day.id, { name })));
          }}
        />
      )}
      <Dialog
        visible={step === 'archive'}
        title={t('manageArchiveDayTitle')}
        message={tf('manageArchiveDayBody', { name: day.name })}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={() => {
          setStep(null);
          void done(() => store.archiveDay(programme.id, day.id));
        }}
      />
      <Dialog
        visible={step === 'restore'}
        title={t('manageRestoreDayTitle')}
        message={tf('manageRestoreDayBody', { name: day.name })}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={() => {
          setStep(null);
          void done(() => store.restoreDay(programme.id, day.id));
        }}
      />
      <Dialog
        visible={step === 'delete'}
        title={t('manageDeleteDayTitle')}
        message={tf('manageDeleteDayBody', { name: day.name })}
        confirmLabel={t('manageDeleteConfirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={() => {
          setStep(null);
          void done(() => store.saveProgramme(removeDay(programme, day.id)));
        }}
      />
      <ActionFailure failure={failure} />
    </View>
  );
}
