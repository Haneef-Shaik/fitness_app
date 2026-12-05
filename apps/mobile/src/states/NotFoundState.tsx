import { t } from '@/lib/i18n';
import { StatePanel } from '@/ui';

export interface NotFoundStateProps {
  onGoHome: () => void;
  testID?: string;
}

/** L-04: the page or record is missing; one way back to Today. */
export function NotFoundState({ onGoHome, testID }: NotFoundStateProps) {
  return (
    <StatePanel
      kind="empty"
      icon="help"
      testID={testID}
      title={t('notFound')}
      body={t('notFoundBody')}
      action={{ label: t('goToToday'), onPress: onGoHome }}
    />
  );
}
