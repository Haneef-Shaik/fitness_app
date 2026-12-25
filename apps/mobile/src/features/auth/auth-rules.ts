import { localDateAt } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

// Pure rules for the auth and onboarding screens (SC-5, PRD 5.1 and 5.2). Nothing here shows text: each refusal is a
// copy key the screen passes to t(), so no server message is ever displayed as it came.

export const PASSWORD_MIN_LENGTH = 12;
export const ADULT_AGE_YEARS = 18;
export const FIRST_BIRTH_DATE = '1900-01-01';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailProblem(email: string): CopyKey | null {
  return EMAIL.test(email.trim()) ? null : 'authErrInvalidEmail';
}

/** Twelve characters minimum; spaces count, so a pasted phrase is a password (PRD 5.1). */
export function passwordProblem(password: string): CopyKey | null {
  return password.length >= PASSWORD_MIN_LENGTH ? null : 'authErrPasswordShort';
}

/** 0 to 4 for the strength meter: it never reaches 3 or 4 for a password the rules refuse. */
export function passwordMeter(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  if (password.length < PASSWORD_MIN_LENGTH) return 1;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((rule) =>
    rule.test(password),
  ).length;
  const score = 2 + (password.length >= 16 ? 1 : 0) + (classes >= 3 ? 1 : 0);
  return Math.min(4, score) as 2 | 3 | 4;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(text: string): boolean {
  const match = DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/**
 * The latest date of birth that is eighteen today: the same calendar day eighteen years earlier. A 29 February
 * clamps to the 28th, as the server's `date - interval '18 years'` does.
 */
export function adultCutoff(localToday: string): string {
  const match = DATE.exec(localToday);
  if (!match) throw new Error('A local date is required');
  const year = Number(match[1]) - ADULT_AGE_YEARS;
  const month = match[2] as string;
  let day = match[3] as string;
  if (month === '02' && day === '29' && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1)
    day = '28';
  return `${String(year).padStart(4, '0')}-${month}-${day}`;
}

export type AgeCheck = { ok: true } | { ok: false; reason: 'invalid' | 'under_18' };

/** Whether a date of birth is eighteen or more on the member's local date (PRD 5.2). The server checks again. */
export function ageCheck(dateOfBirth: string, timezone: string, now: Date = new Date()): AgeCheck {
  if (!isRealDate(dateOfBirth) || dateOfBirth < FIRST_BIRTH_DATE)
    return { ok: false, reason: 'invalid' };
  const cutoff = adultCutoff(localDateAt(now, timezone));
  return dateOfBirth <= cutoff ? { ok: true } : { ok: false, reason: 'under_18' };
}

/** Whole years from a date of birth to a local date, or null when either is not a real date or the birthday is ahead. */
export function ageOn(dateOfBirth: string, localToday: string): number | null {
  if (!isRealDate(dateOfBirth) || !isRealDate(localToday) || dateOfBirth > localToday) return null;
  const [by, bm, bd] = dateOfBirth.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = localToday.split('-').map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

interface Failure {
  readonly code?: unknown;
  readonly status?: unknown;
  readonly message?: unknown;
}

const RATE_LIMITED = new Set(['over_request_rate_limit', 'over_email_send_rate_limit']);
// What a fetch that never got an HTTP answer says, by runtime: Expo's native fetch on Android ("fetch failed: java.net.…",
// the one this app's release build really throws), undici ("fetch failed"), React Native's XHR fetch ("Network request
// failed"), a browser ("Failed to fetch"), and the app's own wait running out ("timed out"). Only a fallback for an error
// that carries no status; the status is the real signal.
const NETWORK =
  /fetch failed|network request failed|failed to fetch|timed out|network error|aborterror|timeouterror/i;

/**
 * True only for a failure to reach the server at all, meaning no HTTP answer.
 *
 * The signal is the HTTP status: supabase-js reports `0` when no answer came (auth-js puts it on the error, PostgREST on
 * the response, which `loadAccountSnapshot` copies onto the error), and any status above 0 means a server replied, however
 * odd its text or empty its code (auth-js uses its "retryable" error class for a gateway 502 or 503 too). A non-empty code
 * (a Postgres or GoTrue code) is a reply as well. Only an error with neither a status nor a code, such as a raw `TypeError`
 * from fetch, is told by its text.
 */
export function isNetworkFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, status, message } = error as Failure;
  if (typeof code === 'string' && code !== '') return false;
  if (typeof status === 'number') return status === 0;
  return NETWORK.test(typeof message === 'string' ? message : '');
}

/**
 * The copy for a refused password log-in. Auth answers `user_banned` for a closed account even when the password is wrong, so
 * it reads exactly like a wrong password: different words would say that the address has an account (PRD 5.1).
 */
export function loginFailureKey(error: unknown): CopyKey {
  const code = (error as Failure | null)?.code;
  return code === 'user_banned' ? 'authErrBadLogin' : authFailureKey(error);
}

/**
 * True when Auth refused a code. It answers `user_banned` for a closed account before it looks at the code, so that counts as
 * a wrong code in every way the screen shows (PRD 5.1).
 */
export function isRefusedCode(error: unknown): boolean {
  const code = (error as Failure | null)?.code;
  return code === 'otp_expired' || code === 'user_banned';
}

/** The copy for a failed auth or onboarding call. Unknown failures get the generic line and never show their own text. */
export function authFailureKey(error: unknown): CopyKey {
  if (typeof error !== 'object' || error === null) return 'authErrGeneric';
  const { code, status, message } = error as Failure;
  const text = typeof message === 'string' ? message : '';
  if (code === 'invalid_credentials') return 'authErrBadLogin';
  // Auth answers a wrong code and an old one alike (403 otp_expired), so the screen says "wrong or expired".
  if (code === 'otp_expired') return 'authErrCodeWrong';
  if (code === 'email_not_confirmed') return 'authErrNotVerified';
  if (typeof code === 'string' && RATE_LIMITED.has(code)) return 'authErrRateLimited';
  if (status === 429) return 'authErrRateLimited';
  if (code === 'weak_password') return 'authErrWeakPassword';
  if (code === '22023' && /at least 18/i.test(text)) return 'authErrUnder18';
  if (code === '22023' && /accept the current/i.test(text)) return 'authErrNoticesChanged';
  if (status === 500 && /^error creating identity$/i.test(text)) return 'authErrProviderExists';
  if (isNetworkFailure(error)) return 'authErrNetwork';
  return 'authErrGeneric';
}
