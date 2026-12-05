import { t, tf } from '@/lib/i18n';
import { StatePanel } from '@/ui';
import { supportReference } from './support-reference';

export interface ErrorStateProps {
  /** An opaque id for this failure (an operation id, or one made when it happened); never an error message. */
  referenceId: string;
  /** Only read to tell a connection problem from any other; its message and stack are never shown. */
  error?: unknown;
  title?: string;
  body?: string;
  onRetry: () => void;
  testID?: string;
}

const NETWORK_FAILURE = /network|fetch|timed? ?out|offline|connection/i;

function isConnectionProblem(error: unknown): boolean {
  return error instanceof Error && NETWORK_FAILURE.test(error.message);
}

/** L-03: a recoverable error says what happened in plain words, offers the way forward and a support reference. */
export function ErrorState({ referenceId, error, title, body, onRetry, testID }: ErrorStateProps) {
  const fallbackBody = isConnectionProblem(error) ? t('errorConnectionBody') : t('errorGeneralBody');
  return (
    <StatePanel
      kind="error"
      testID={testID}
      title={title ?? t('errorTitle')}
      body={body ?? fallbackBody}
      action={{ label: t('tryAgain'), onPress: onRetry }}
      supportReference={tf('supportReference', { reference: supportReference(referenceId) })}
    />
  );
}
