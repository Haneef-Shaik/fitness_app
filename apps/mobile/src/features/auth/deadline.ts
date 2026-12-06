/**
 * How long the gate waits for the server on a cold start before it treats the server as unreachable. A backend that accepts
 * the connection and never answers (a captive portal, a dead mobile signal) produces no error at all on Android, so without
 * a limit the member would stay on "Checking your account" for ever. Ten seconds is past a slow answer on a poor signal and
 * short of a member giving up; an account this device has admitted then opens from its cache, any other gets Try again.
 */
export const SERVER_WAIT_MS = 10_000;

/**
 * The failure of a wait that ran out. It has no HTTP status because no HTTP answer came, and that is how
 * `isNetworkFailure` recognises it (status 0), the same as a refused connection.
 */
export function waitedTooLong(ms: number): Error & { status: 0 } {
  return Object.assign(new Error(`No answer from the server within ${ms} ms`), {
    name: 'TimeoutError',
    status: 0 as const,
  });
}

/** The promise's own outcome if it settles within `ms`, otherwise a rejection that is a network failure. */
export function withDeadline<T>(promise: Promise<T>, ms: number = SERVER_WAIT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(waitedTooLong(ms)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (failure: unknown) => {
        clearTimeout(timer);
        reject(failure);
      },
    );
  });
}
