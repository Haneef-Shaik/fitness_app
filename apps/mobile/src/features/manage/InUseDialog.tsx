import { t } from '@/lib/i18n';
import { Dialog } from '@/ui';

/**
 * A delete the server refused because the item is used (SQLSTATE 23503). It is a dialog, not a banner, so the member always sees it
 * even when Manage sits far below the fold of a long programme: it says why and offers Archive instead, unless already archived.
 */
export function InUseDialog({
  visible,
  message,
  canArchive,
  onArchive,
  onClose,
}: {
  visible: boolean;
  message: string;
  canArchive: boolean;
  onArchive: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      visible={visible}
      title={t('manageInUseTitle')}
      message={message}
      confirmLabel={canArchive ? t('manageArchiveInstead') : t('close')}
      cancelLabel={canArchive ? t('cancel') : t('manageKeep')}
      onConfirm={canArchive ? onArchive : onClose}
      onCancel={onClose}
      testID="in-use-dialog"
    />
  );
}
