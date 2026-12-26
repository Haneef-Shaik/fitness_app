import { t } from '@/lib/i18n';
import { StatePanel } from '@/ui';

/**
 * Takes the place of a form that adds something, once the server says an earlier try of it was saved and its answer lost. The
 * form must not stay: its next send would add a second one, or be about something else that was typed over it since.
 */
export function SavedBefore({
  label,
  onOpen,
}: {
  /** What opening the saved one is called, from `t()`. */
  readonly label: string;
  readonly onOpen: () => void;
}) {
  return (
    <StatePanel
      kind="empty"
      icon="check"
      title={t('deskSavedBefore')}
      body={t('deskSavedBeforeBody')}
      action={{ label, onPress: onOpen }}
      announce
    />
  );
}
