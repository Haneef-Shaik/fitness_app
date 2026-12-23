import { useState } from 'react';
import { challengeAliasValid, challengeDisplayName } from '@fitlog/domain';
import { memberCommand } from '@/data/gym-challenges-api';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Field, Sheet } from '@/ui';
import { ErrorLine } from './ErrorLine';
import { boardName } from './names';
import { useCommand } from './use-command';

/** The notice a member confirms when opting in, recorded with the opt-in. Replaced when counsel approves one. */
export const CHALLENGE_NOTICE_VERSION = 'development-notice:v1';

/** Opting in (PRD 17): who will see what, the masked name as it will appear, an optional nickname, then one deliberate press. */
export function JoinSheet({
  gymId,
  challengeId,
  onJoined,
  onDismiss,
}: {
  readonly gymId: string;
  readonly challengeId: string;
  readonly onJoined: () => void;
  readonly onDismiss: () => void;
}) {
  const { profile } = useMember();
  const command = useCommand(onJoined);
  const [alias, setAlias] = useState('');
  const nickname = alias.trim();
  const valid = nickname === '' || challengeAliasValid(nickname);
  const shown = challengeDisplayName(profile.displayName, valid && nickname ? nickname : null);

  async function join() {
    const payload = {
      challengeId,
      noticeVersion: CHALLENGE_NOTICE_VERSION,
      ...(nickname ? { alias: nickname } : {}),
    };
    const done = await command.run(JSON.stringify(payload), (id) =>
      memberCommand({ id, gymId, kind: 'challenge.join', payload }),
    );
    if (done) onJoined();
  }

  return (
    <Sheet visible title={t('chlJoinTitle')} closeLabel={t('chlCancel')} onDismiss={onDismiss}>
      <AppText>{t('chlJoinNotice')}</AppText>
      <Field
        label={t('chlAliasLabel')}
        value={alias}
        onChangeText={setAlias}
        maxLength={24}
        {...(valid ? {} : { error: t('chlErrAlias') })}
      />
      <AppText variant="title">{tf('chlJoinPreview', { name: boardName(shown) })}</AppText>
      <ErrorLine copyKey={command.error} />
      <AppButton
        label={t('chlJoinConfirm')}
        disabled={!valid}
        loading={command.busy}
        onPress={() => void join()}
      />
    </Sheet>
  );
}
