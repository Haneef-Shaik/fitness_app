import { t } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { Header, Screen, StatePanel } from '@/ui';
import type { AccountFailure } from '../hooks';

/** A member's record that is not here yet, or could not be read: never an empty page and never a dead end. */
export function AccountPending(props: {
  readonly title: string;
  readonly failure: AccountFailure | null;
  readonly reload: () => void;
}) {
  return (
    <Screen>
      <Header title={props.title} back />
      {props.failure ? (
        <ErrorState
          referenceId={props.failure.referenceId}
          error={props.failure.error}
          onRetry={props.reload}
        />
      ) : (
        <StatePanel kind="loading" title={t('loadingData')} />
      )}
    </Screen>
  );
}
