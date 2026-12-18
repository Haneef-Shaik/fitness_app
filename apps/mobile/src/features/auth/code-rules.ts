import type { CopyKey } from '@/lib/i18n';

// Pure rules for sign-in by phone and by one-time code (G13.test, D24; PRD 5.1). Nothing here shows text: each refusal is a
// copy key the screen passes to t(). The server does not cap wrong codes locally and Auth does not tell a wrong code from an
// old one, so the five-attempt cap and the five-minute life are kept here, by the app, in front of the server's answer.

export const CODE_LENGTH = 6;
/** PRD 5.1: a code works for five minutes. */
export const CODE_LIFE_SECONDS = 300;
/** PRD 5.1: five verification attempts per challenge. */
export const MAX_CODE_ATTEMPTS = 5;
/** PRD 5.1: a new code can be asked for after 60 seconds. */
export const RESEND_SECONDS = 60;
/** India is the only enabled delivery country at launch (PRD 5.1); the number stays international E.164. */
export const COUNTRY_CODE = '91';
const NATIONAL_LENGTH = 10;

/** Digits only: spaces, dashes, dots and brackets typed or pasted are dropped; a leading plus is kept to tell +91 from 91. */
function cleaned(input: string): { plus: boolean; digits: string } | null {
  const text = input.trim();
  if (!/^\+?[\d\s().-]*$/.test(text)) return null;
  return { plus: text.startsWith('+'), digits: text.replace(/\D/g, '') };
}

/** The E.164 number for what the member typed (national digits, a 0 trunk prefix, or +91 / 91 in front), or null. */
export function toE164(input: string): string | null {
  const read = cleaned(input);
  if (!read) return null;
  let { digits } = read;
  if (digits.startsWith(COUNTRY_CODE) && digits.length === COUNTRY_CODE.length + NATIONAL_LENGTH)
    digits = digits.slice(COUNTRY_CODE.length);
  else if (read.plus) return null;
  else if (digits.startsWith('0') && digits.length === NATIONAL_LENGTH + 1)
    digits = digits.slice(1);
  return digits.length === NATIONAL_LENGTH ? `+${COUNTRY_CODE}${digits}` : null;
}

export const phoneProblem = (input: string): CopyKey | null =>
  toE164(input) ? null : 'authErrInvalidPhone';

/** The number as the code screen shows it: the country code and the last four digits only. */
export const maskPhone = (e164: string): string =>
  `+${COUNTRY_CODE} ${'•'.repeat(6)}${e164.slice(-4)}`;

/** What a code field keeps: digits only, at most six, so a pasted "123 456" or an autofilled code works. */
export const codeDigits = (input: string): string => input.replace(/\D/g, '').slice(0, CODE_LENGTH);

export const codeProblem = (input: string): CopyKey | null =>
  new RegExp(`^\\d{${CODE_LENGTH}}$`).test(input) ? null : 'authErrCodeFormat';

/** One code that was sent: when, and how many wrong codes have been tried against it. Never mutated. */
export interface Challenge {
  readonly issuedAt: number;
  readonly wrong: number;
}
export type CodeStatus = 'ready' | 'locked' | 'expired';

export const newChallenge = (now: number): Challenge => ({ issuedAt: now, wrong: 0 });
export const afterWrongCode = (challenge: Challenge): Challenge => ({
  ...challenge,
  wrong: challenge.wrong + 1,
});
export const attemptsLeft = (challenge: Challenge): number =>
  Math.max(0, MAX_CODE_ATTEMPTS - challenge.wrong);

/** Locked wins over expired: either way the member needs a new code, and the lock is the one that was earned. */
export function codeStatus(challenge: Challenge, now: number): CodeStatus {
  if (challenge.wrong >= MAX_CODE_ATTEMPTS) return 'locked';
  return now - challenge.issuedAt >= CODE_LIFE_SECONDS * 1000 ? 'expired' : 'ready';
}
