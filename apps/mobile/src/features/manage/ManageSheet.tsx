import { useState } from 'react';
import { View } from 'react-native';
import type { Exercise } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Icon, ListRow, Sheet } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { SimilarNotice } from './SimilarNotice';
import type { SimilarExercise } from './similar-name';

export type ManageKind = 'rename' | 'duplicate' | 'archive' | 'restore' | 'delete';

const ICON: Record<ManageKind, IconName> = {
  rename: 'edit',
  duplicate: 'add',
  archive: 'history',
  restore: 'refresh',
  delete: 'delete',
};
const LABEL = {
  rename: 'manageRename',
  duplicate: 'manageDuplicate',
  archive: 'manageArchive',
  restore: 'manageRestore',
  delete: 'manageDelete',
} as const;
const HINT = {
  rename: 'manageRenameHint',
  duplicate: 'manageDuplicateHint',
  archive: 'manageArchiveHint',
  restore: 'manageRestoreHint',
  delete: 'manageDeleteHint',
} as const;

function ActionMark({ kind }: { kind: ManageKind }) {
  const { theme } = useTheme();
  const destructive = kind === 'delete';
  return (
    <View
      style={{
        width: theme.dimensions.touchTarget,
        height: theme.dimensions.touchTarget,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: destructive ? theme.colors.errorContainer : theme.colors.surfaceHigh,
      }}
    >
      <Icon name={ICON[kind]} role={destructive ? 'onErrorContainer' : 'onSurfaceVariant'} />
    </View>
  );
}

export interface ManageSheetProps {
  visible: boolean;
  /** What is being managed, as the member named it. */
  name: string;
  /** The actions this item allows, in the order shown: delete last. */
  actions: readonly ManageKind[];
  onPick: (action: ManageKind) => void;
  onDismiss: () => void;
  testID?: string;
}

/** The one place to rename, copy, archive, restore or delete something the member owns: a sheet of expressive rows, the delete row last. */
export function ManageSheet({
  visible,
  name,
  actions,
  onPick,
  onDismiss,
  testID,
}: ManageSheetProps) {
  const { theme } = useTheme();
  return (
    <Sheet
      visible={visible}
      title={tf('manageSheetTitle', { name })}
      closeLabel={t('close')}
      onDismiss={onDismiss}
      {...(testID ? { testID } : {})}
    >
      <View style={{ gap: theme.spacing.sm }}>
        {actions.map((kind) => (
          <ListRow
            key={kind}
            title={t(LABEL[kind])}
            supporting={t(HINT[kind])}
            leading={<ActionMark kind={kind} />}
            onPress={() => onPick(kind)}
          />
        ))}
      </View>
    </Sheet>
  );
}

export interface RenameSheetProps {
  visible: boolean;
  currentName: string;
  onSave: (name: string) => void;
  onDismiss: () => void;
  busy?: boolean;
  /** Exercises only (PRD 6.1): a look-alike of what is typed warns here, and never blocks the save. */
  findSimilar?: (typed: string) => SimilarExercise | null;
  onOpenSimilar?: (exercise: Exercise) => void;
}

/** Rename in a sheet: names are 1 to 100 trimmed characters (PRD 4.3); a bad name keeps what was typed and says why. */
export function RenameSheet({
  visible,
  currentName,
  onSave,
  onDismiss,
  busy = false,
  findSimilar,
  onOpenSimilar,
}: RenameSheetProps) {
  const { theme } = useTheme();
  const [typed, setTyped] = useState(currentName);
  const [tried, setTried] = useState(false);
  const name = typed.trim();
  const valid = name.length >= 1 && name.length <= 100;
  const similar = findSimilar && name !== currentName ? findSimilar(name) : null;
  return (
    <Sheet
      visible={visible}
      title={t('manageRenameTitle')}
      closeLabel={t('close')}
      onDismiss={onDismiss}
      testID="rename-sheet"
    >
      <View style={{ gap: theme.spacing.md }}>
        <Field
          label={t('manageNameLabel')}
          value={typed}
          onChangeText={setTyped}
          maxLength={120}
          autoFocus
          {...(tried && !valid ? { error: t('manageNameNeeded') } : {})}
        />
        {similar && (
          <SimilarNotice similar={similar} onOpen={() => onOpenSimilar?.(similar.exercise)} />
        )}
        <AppText variant="caption" tone="muted">
          {t('manageRenameHint')}
        </AppText>
        <AppButton
          label={t('manageSave')}
          loading={busy}
          disabled={busy}
          onPress={() => (valid ? onSave(name) : setTried(true))}
        />
      </View>
    </Sheet>
  );
}
