import { t } from '@/lib/i18n';
import { StatePanel } from '@/ui';

export interface SessionExpiredStateProps {
  onSignIn: () => void;
  testID?: string;
}

/** L-05: the session ended. It shows no member data, only the way back in, and is announced. */
export function SessionExpiredState({ onSignIn, testID }: SessionExpiredStateProps) {
  return (
    <StatePanel
      kind="unauthorized"
      icon="schedule"
      announce
      testID={testID}
      title={t('sessionExpiredTitle')}
      body={t('sessionExpiredBody')}
      action={{ label: t('signIn'), onPress: onSignIn }}
    />
  );
}
