import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Sheet } from '@/ui';

/** Confirms archiving a template, saying what stays true: accepted copies stay the members', waiting offers can still be accepted. */
export function ArchiveSheet({
  name,
  busy,
  onDismiss,
  onConfirm,
}: {
  readonly name: string;
  readonly busy: boolean;
  readonly onDismiss: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <Sheet visible title={t('gpArchiveTitle')} closeLabel={t('gpCancel')} onDismiss={onDismiss}>
      <AppText>{tf('gpArchiveBody', { name })}</AppText>
      <AppButton label={t('gpArchiveConfirm')} loading={busy} onPress={onConfirm} />
    </Sheet>
  );
}
