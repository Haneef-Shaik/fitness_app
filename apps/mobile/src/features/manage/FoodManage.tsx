import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { foodDraftSchema, type Food } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import {
  foodArchiveOperation,
  foodSaveOperation,
  submitFoodOperation,
} from '@/features/food/food-commands';
import { ActionFailure, useAction } from '@/features/training/parts/use-action';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, Banner, Dialog } from '@/ui';
import { deleteFood } from './manage-commands';
import { ManageSheet, RenameSheet, type ManageKind } from './ManageSheet';
import { useDeleteFlow } from './use-delete-flow';
import { useOperationId } from './use-operation-id';

type Step = null | 'manage' | 'rename' | 'archive' | 'restore' | 'delete';

/** The food as the member would write it, with a new name: everything else (aliases, brand, servings) is carried over untouched. */
export const renamedFoodDraft = (food: Food, name: string) =>
  foodDraftSchema.parse({
    id: food.id,
    name,
    aliases: food.aliases,
    brand: food.brand,
    referenceQuantity: food.referenceQuantity,
    referenceUnit: food.referenceUnit,
    nutrients: food.nutrients,
    servings: food.servings,
    source: food.source,
  });

/**
 * Rename, copy, archive, restore and delete for one of the member's own foods (PRD 4.3, 9.2). These are online commands: nothing is
 * queued, a refusal changes nothing, and the cache is reloaded from the server afterwards. Meals already logged keep the version
 * they used; delete works only for a food no meal and no recipe uses.
 */
export function FoodManage({ food }: { food: Food }) {
  const { profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const del = useDeleteFlow();
  const [step, setStep] = useState<Step>(null);
  const writeOp = useOperationId();
  const actions: ManageKind[] = food.archived
    ? ['restore', 'delete']
    : ['rename', 'duplicate', 'archive', 'delete'];
  // The command is built inside the action, so a draft that fails its schema shows in the failure panel, not as a crash.
  const send = (build: () => Parameters<typeof submitFoodOperation>[2], after?: () => void) =>
    run(async () => {
      await submitFoodOperation(store, sendOperation, build());
      writeOp.settled();
      after?.();
    });
  const setArchived = (archived: boolean) => {
    setStep(null);
    del.clearInUse();
    void send(
      () =>
        foodArchiveOperation(
          profile.id,
          writeOp.idFor(`archive:${archived}`),
          food.id,
          food.version,
          archived,
        ),
      () => router.back(),
    );
  };
  const confirmDelete = () => {
    setStep(null);
    void del.confirm(
      (operationId) =>
        store.onlineDelete(() =>
          deleteFood(food, profile.id, { operationId }).then(() => undefined),
        ),
      () => router.back(),
    );
  };
  return (
    <View style={{ gap: theme.spacing.md }}>
      {del.inUse && (
        <>
          <Banner kind="warning" message={t('manageInUseFood')} />
          {!food.archived && (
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
        name={food.name}
        actions={actions}
        onPick={(action) => {
          if (action === 'duplicate') {
            setStep(null);
            router.push({ pathname: '/food-custom', params: { copyOf: food.id } });
          } else setStep(action);
        }}
        onDismiss={() => setStep(null)}
      />
      {step === 'rename' && (
        <RenameSheet
          visible
          currentName={food.name}
          onDismiss={() => setStep(null)}
          onSave={(name) => {
            setStep(null);
            void send(() =>
              foodSaveOperation(
                profile.id,
                writeOp.idFor(`rename:${name}`),
                renamedFoodDraft(food, name),
                food.version,
              ),
            );
          }}
        />
      )}
      <Dialog
        visible={step === 'archive'}
        title={t('manageArchiveFoodTitle')}
        message={tf('manageArchiveFoodBody', { name: food.name })}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={() => setArchived(true)}
      />
      <Dialog
        visible={step === 'restore'}
        title={t('manageRestoreTitle')}
        message={tf('manageRestoreBody', { name: food.name })}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={() => setArchived(false)}
      />
      <Dialog
        visible={step === 'delete'}
        title={t('manageDeleteFoodTitle')}
        message={tf('manageDeleteFoodBody', { name: food.name })}
        confirmLabel={t('manageDeleteConfirm')}
        cancelLabel={t('cancel')}
        onCancel={() => setStep(null)}
        onConfirm={confirmDelete}
      />
    </View>
  );
}
