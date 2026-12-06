// The failures the app really sees, copied byte for byte from where they were captured (docs/evidence/SC-5-fix1/captured-real-errors.md).
// SC-5's first tests used `new Error('Network request failed')`, which this app's fetch never throws on a device.

/**
 * CAPTURED ON THE DEVICE (release build, emulator-5556, Android 14), with the backend stopped and again in airplane mode:
 * what supabase-js hands back for a failed PostgREST call, which the gate threw as it came. Expo's native fetch, not React
 * Native's XHR fetch, produced the message. The error carries no status: the HTTP status (0) is on the response.
 */
export const DEVICE_POSTGREST_UNREACHABLE = {
  message: 'Error: fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:56921',
  details:
    'Error: java.net.ConnectException: Failed to connect to /10.0.2.2:56921\n    at CodedError (address at index.android.bundle:1:929959)',
  hint: '',
  code: '',
} as const;

/** CAPTURED IN NODE (supabase-js 2.118.0, refused port): the same wrapper around undici's failure. */
export const NODE_POSTGREST_UNREACHABLE = {
  message: 'TypeError: fetch failed',
  details: 'TypeError: fetch failed\n\nCaused by: Error: connect ECONNREFUSED 127.0.0.1:59999 ',
  hint: '',
  code: '',
} as const;

/** CAPTURED IN NODE: what auth-js throws for a sign-in or a refresh with no HTTP answer (status 0, no code). */
export const NODE_AUTH_UNREACHABLE = Object.assign(new Error('fetch failed'), {
  name: 'AuthRetryableFetchError',
  __isAuthError: true,
  status: 0,
  code: undefined,
});

/** CONSTRUCTED HYBRID, NOT CAPTURED: the node-captured auth-js error with the Android PostgREST message spliced in (the device-side auth message was never captured). */
export const DEVICE_STYLE_AUTH_UNREACHABLE = Object.assign(
  new Error('fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:56921'),
  { name: 'AuthRetryableFetchError', __isAuthError: true, status: 0, code: undefined },
);

/** NOT OBSERVED on this build (classic React Native XHR fetch). Kept because other builds may throw it. */
export const CLASSIC_RN_FETCH_FAILURE = new TypeError('Network request failed');

/** NOT OBSERVED (a browser): the web build's failure. */
export const BROWSER_FETCH_FAILURE = new TypeError('Failed to fetch');

/** PostgREST's wrapper when the request was aborted by a timeout: no HTTP answer, hint says so (read from postgrest-js source). */
export const POSTGREST_ABORTED = {
  message: 'AbortError: The user aborted a request.',
  details: '',
  hint: 'Request was aborted (timeout or manual cancellation)',
  code: '',
} as const;

// Server answers: a reply came back, so the server was reached, whatever the text says. EVERYTHING BELOW IS CONSTRUCTED (built from the library sources and the HTTP rules), NOT CAPTURED on a device.

/** auth-js raises its retryable class for a gateway answer too (502, 503, 504): a real status, so an answer. */
export const AUTH_GATEWAY_ANSWER = Object.assign(new Error('HTTP 503'), {
  name: 'AuthRetryableFetchError',
  __isAuthError: true,
  status: 503,
});
export const POSTGREST_REFUSED_READ = {
  message: 'permission denied for table profiles',
  details: '',
  hint: '',
  code: '42501',
} as const;
export const REVOKED_SESSION_401 = {
  message: 'JWT expired',
  code: 'PGRST301',
  status: 401,
} as const;
export const FORBIDDEN_403 = { message: 'forbidden', code: '', status: 403 } as const;
/** A 500 with a body, and a PostgREST error wrapper with an empty code (status taken from the response). */
export const SERVER_500_WITH_BODY = {
  message: 'Internal server error: relation "profiles" fetch failed',
  code: '',
  status: 500,
} as const;
export const GATEWAY_502_EMPTY_CODE = {
  message: 'An invalid response was received from the upstream server',
  code: '',
  status: 502,
} as const;
