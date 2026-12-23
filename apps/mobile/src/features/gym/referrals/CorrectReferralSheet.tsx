import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { REFERRAL_CORRECTION_REASONS } from '@fitlog/domain';
import { referralCommand } from '@/data/gym-challenges-api';
import { ErrorLine } from '@/features/gym/challenges/ErrorLine';
import { useCommand } from '@/features/gym/challenges/use-command';
import { t, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Field, Sheet } from '@/ui';
import { typedCode } from './referral-code';

type Reason = (typeof REFERRAL_CORRECTION_REASONS)[number];

const REASONS: Readonly<Record<Reason, CopyKey>> = {
  wrong_code: 'chlReasonWrongCode',
  duplicate: 'chlReasonDuplicate',
  self_referral: 'chlReasonSelf',
  not_authorised: 'chlReasonNotAuthorised',
  entered_in_error: 'chlReasonEntered',
};

/** Owner or manager: void a referral, or move it to the right code. Both keep the old row, with the reason (PRD 17). */
export function CorrectReferralSheet({
  gymId,
  referralId,
  onDone,
  onDismiss,
}: {
  readonly gymId: string;
  readonly referralId: string;
  readonly onDone: () => void;
  readonly onDismiss: () => void;
}) {
  const { theme } = useTheme();
  const command = useCommand(onDone);
  const [voiding, setVoiding] = useState(false);
  const [replacementId] = useState(() => Crypto.randomUUID());
  const [reason, setReason] = useState<Reason>('wrong_code');
  const [code, setCode] = useState('');
  const [refusal, setRefusal] = useState<CopyKey | null>(null);

  async function send(payload: Record<string, unknown>) {
    setRefusal(null);
    const done = await command.run(JSON.stringify(payload), (id) =>
      referralCommand({ id, gymId, kind: 'referral.correct', payload }),
    );
    if (done) onDone();
  }

  function reassign() {
    const clean = typedCode(code);
    if (clean === null) {
      setRefusal('chlErrCodeShape');
      return;
    }
    void send({ referralId, action: 'reassign', reason, code: clean, replacementId });
  }

  return (
    <Sheet visible title={t('chlCorrectTitle')} closeLabel={t('chlCancel')} onDismiss={onDismiss}>
      <AppText variant="label">{t('chlReasonLabel')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs }}>
        {REFERRAL_CORRECTION_REASONS.map((one) => (
          <Chip
            key={one}
            label={t(REASONS[one])}
            selected={reason === one}
            onPress={() => setReason(one)}
          />
        ))}
      </View>
      <ErrorLine copyKey={refusal ?? command.error} />
      {voiding ? (
        // A second press in the same sheet: a voided referral cannot be brought back.
        <>
          <AppText accessibilityRole="alert">{t('chlVoidWarning')}</AppText>
          <AppButton
            label={t('chlVoidConfirm')}
            loading={command.busy}
            onPress={() => void send({ referralId, action: 'void', reason })}
          />
        </>
      ) : (
        <AppButton label={t('chlVoid')} variant="outline" onPress={() => setVoiding(true)} />
      )}
      <Field
        label={t('chlNewCodeLabel')}
        value={code}
        autoCapitalize="characters"
        autoCorrect={false}
        onChangeText={setCode}
      />
      <AppButton label={t('chlReassign')} variant="secondary" onPress={reassign} />
    </Sheet>
  );
}
