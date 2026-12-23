import { useRef, useState } from 'react';
import { unlinkMember } from '@/data/gym-join-api';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Dialog } from '@/ui';
import { commandErrorKey } from './screens/command-error';

/**
 * G18.join: removes an account that was linked to the wrong register row. The register entry stays; the account loses access to the gym at
 * once and its used invite cannot link it again. Shown to owner and manager (the server refuses anyone else).
 */
export function UnlinkSection(props: {
  /** Whether an account is linked now. The message of a finished unlink stays after it turns false. */
  linked: boolean;
  gymId: string;
  memberId: string;
  memberName: string;
  revision: number;
  onUnlinked: () => Promise<unknown>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sending = useRef(false);

  async function unlink() {
    setAsking(false);
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await unlinkMember(props.gymId, props.memberId, props.revision);
      setMessage(t('unlinkAccountDone'));
    } catch (error) {
      setMessage(t(commandErrorKey(error)));
      return;
    } finally {
      sending.current = false;
      setBusy(false);
    }
    // The unlink is done. A refresh that fails shows its own state on the screen and does not undo that.
    await props.onUnlinked().catch(() => undefined);
  }

  return (
    <>
      {props.linked && (
        <AppButton
          label={t('unlinkAccount')}
          variant="outline"
          loading={busy}
          disabled={busy}
          onPress={() => setAsking(true)}
        />
      )}
      {message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
      <Dialog
        visible={asking}
        title={tf('unlinkAccountTitle', { name: props.memberName })}
        message={t('unlinkAccountBody')}
        confirmLabel={t('unlinkAccountConfirm')}
        cancelLabel={t('cancel')}
        onConfirm={() => void unlink()}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
