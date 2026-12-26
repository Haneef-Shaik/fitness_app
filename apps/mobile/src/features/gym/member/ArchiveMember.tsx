import { useRef, useState } from 'react';
import { gymCommand, type GymMember } from '@/data/gym-api';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { Banner, Dialog } from '@/ui';
import { useGym } from '../GymProvider';
import { commandErrorKey } from '../screens/command-error';

/** Asks before a member leaves the list or comes back to it, and says so when the server did not take it. */
export function ArchiveMember(props: {
  readonly member: GymMember;
  readonly asking: boolean;
  readonly onClose: () => void;
  readonly onDone: () => Promise<unknown>;
}) {
  const { member, asking, onClose, onDone } = props;
  const { gym } = useGym();
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const sending = useRef(false);

  async function save() {
    onClose();
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    try {
      await gymCommand(gym.id, 'member.archive', {
        memberId: member.id,
        expectedRevision: member.revision,
        archived: !member.archived,
      });
    } catch (error) {
      setProblem(commandErrorKey(error));
      return;
    } finally {
      sending.current = false;
    }
    // It is saved. A refresh that fails does not undo that.
    await onDone().catch(() => undefined);
  }
  const back = member.archived;
  return (
    <>
      {problem && <Banner kind="error" message={t(problem)} />}
      <Dialog
        visible={asking}
        title={tf(back ? 'deskRestoreTitle' : 'deskArchiveTitle', { name: member.name })}
        message={t(back ? 'deskRestoreBody' : 'deskArchiveBody')}
        confirmLabel={t(back ? 'deskRestore' : 'deskArchive')}
        cancelLabel={t('cancel')}
        onConfirm={() => void save()}
        onCancel={onClose}
      />
    </>
  );
}
