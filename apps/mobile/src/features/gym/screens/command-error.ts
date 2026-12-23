import type { CopyKey } from '@/lib/i18n';

// The platform names the cause first ("TypeError: Network request failed"), and postgrest-js reports it as an error
// with an empty code, so the text is searched, not anchored.
const NETWORK =
  /(network request failed|failed to fetch|network error|request timed out|timed out|timeout|aborted|failed to connect|unable to resolve host|internet connection appears to be offline|network connection was lost|network is unreachable|connection (abort|refused|reset|closed)|software caused connection abort)/i;

const messageOf = (error: unknown): string =>
  typeof (error as { message?: unknown } | null)?.message === 'string'
    ? (error as { message: string }).message
    : '';

/** A status code means the server answered; no code (or an empty one) means nothing came back. */
const hasStatusCode = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code !== '';
};

/** postgrest-js sets `code` to an empty string (never leaves it out) when no usable answer came back from the server. */
const hasEmptyCode = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '';

/**
 * Whether a failure is "no answer from the server" (no connection, a timeout, an aborted request), as opposed to an
 * answer from the server. An empty code says so by itself, whatever the platform's wording; an error with no code
 * at all (our own, or a platform error) is read by its words.
 */
export function isConnectionProblem(error: unknown): boolean {
  if (hasStatusCode(error)) return false;
  return hasEmptyCode(error) || NETWORK.test(messageOf(error));
}

/**
 * The server refused this account: what was read before may no longer be theirs to see. 42501 is a role without the permission;
 * PT404 is an account with no role left in the gym at all (the server does not say the gym exists).
 */
export function isRefusal(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === '42501' || code === 'PT403' || code === 'PT404';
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
