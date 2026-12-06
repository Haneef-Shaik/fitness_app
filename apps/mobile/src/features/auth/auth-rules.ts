import { localDateAt } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

// Pure rules for the auth and onboarding screens (SC-5, PRD 5.1 and 5.2). Nothing here shows text: each refusal is a
// copy key the screen passes to t(), so no server message is ever displayed as it came.

export const PASSWORD_MIN_LENGTH = 12;
export const ADULT_AGE_YEARS = 18;
const FIRST_BIRTH_DATE = '1900-01-01';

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

const RATE_LIMITED = new Set([
  'over_request_rate_limit',
  'over_email_send_rate_limit',
  'over_sms_send_rate_limit',
]);
const NETWORK = /network request failed|failed to fetch|timed out|network error/i;

/**
 * True only for a failure to reach the server at all (no HTTP answer): a fetch `TypeError`, or a PostgREST error wrapping
 * one, which carries an empty code. A server answer, even an error, is never a network failure.
 */
export function isNetworkFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, status, message } = error as Failure;
  const text = typeof message === 'string' ? message : '';
  const answered = (typeof code === 'string' && code !== '') || typeof status === 'number';
  return NETWORK.test(text) && !answered;
}

/** The copy for a failed auth or onboarding call. Unknown failures get the generic line and never show their own text. */
export function authFailureKey(error: unknown): CopyKey {
  if (typeof error !== 'object' || error === null) return 'authErrGeneric';
  const { code, status, message } = error as Failure;
  const text = typeof message === 'string' ? message : '';
  if (code === 'invalid_credentials') return 'authErrBadLogin';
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
