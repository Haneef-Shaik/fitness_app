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
