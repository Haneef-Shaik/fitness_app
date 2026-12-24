import { t, tf, type CopyKey } from '@/lib/i18n';
import { useReportProblem } from '@/features/report/report-context';
import { StatePanel } from '@/ui';
import { supportReference } from './support-reference';

export interface ErrorStateProps {
  /** An opaque id for this failure (an operation id, or one made when it happened); never an error message. */
  referenceId: string;
  /** Only read to tell a connection problem from any other; its message and stack are never shown. */
  error?: unknown;
  /** Copy keys, not strings: a caller cannot pass an error message here by mistake. */
  title?: CopyKey;
  body?: CopyKey;
  onRetry: () => void;
  testID?: string | undefined;
}

const NETWORK_FAILURE =
  /^(network request failed|failed to fetch|network error|request timed out|timeout)\b/i;

/** Only a real `Error` whose message is one of the platform's own connection messages counts. */
function isConnectionProblem(error: unknown): boolean {
  return error instanceof Error && NETWORK_FAILURE.test(error.message);
}

/** L-03: a recoverable error says what happened in plain words, offers the way forward and a support reference. */
export function ErrorState({ referenceId, error, title, body, onRetry, testID }: ErrorStateProps) {
  const fallbackBody: CopyKey = isConnectionProblem(error)
    ? 'errorConnectionBody'
    : 'errorGeneralBody';
  const reference = supportReference(referenceId);
  const report = useReportProblem();
  return (
    <StatePanel
      kind="error"
      testID={testID}
      title={t(title ?? 'errorTitle')}
      body={t(body ?? fallbackBody)}
      action={{ label: t('tryAgain'), onPress: onRetry }}
      {...(report && {
        secondaryAction: { label: t('reportThis'), onPress: () => report({ reference }) },
      })}
      supportReference={tf('supportReference', { reference })}
    />
  );
}
