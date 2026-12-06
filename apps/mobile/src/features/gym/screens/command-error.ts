import type { CopyKey } from '@/lib/i18n';

// The platform names the cause first ("TypeError: Network request failed"), and postgrest-js reports it as an error
// with an empty code, so the text is searched, not anchored.
const NETWORK =
  /(network request failed|failed to fetch|network error|request timed out|timed out|timeout|aborted)/i;

const messageOf = (error: unknown): string =>
  typeof (error as { message?: unknown } | null)?.message === 'string'
    ? (error as { message: string }).message
    : '';

/** A status code means the server answered; no code (or an empty one) means nothing came back. */
const hasStatusCode = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code !== '';
};

/** Whether a failure is the platform's own "no connection" error, as opposed to an answer from the server. */
export function isConnectionProblem(error: unknown): boolean {
  return !hasStatusCode(error) && NETWORK.test(messageOf(error));
}

/** Which sentence a failed gym command is shown as. The server's own message is never put on screen. */
export function commandErrorKey(error: unknown): CopyKey {
  if (isConnectionProblem(error)) return 'ownErrOffline';
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code !== '') {
    if (code === 'PT409' || code === '40001' || code === '23505') return 'ownErrChanged';
    if (code === 'PT423') return 'ownErrReadOnly';
    if (code === '42501' || code === 'PT403' || code === 'PT404') return 'ownErrDenied';
    if (code === 'PT422' || code.startsWith('22') || code.startsWith('23')) return 'ownErrRejected';
  }
  return 'ownErrGeneral';
}
