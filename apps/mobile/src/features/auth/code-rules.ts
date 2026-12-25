import type { CopyKey } from '@/lib/i18n';

// Pure rules for sign-in by a one-time code sent to an email address (G13.test, D24; PRD 5.1). Nothing here shows text: each refusal is a
// copy key the screen passes to t(). The server does not cap wrong codes locally and Auth does not tell a wrong code from an
// old one, so the five-attempt cap and the five-minute life are kept here, by the app, in front of the server's answer.

/**
 * PRD 5.1: six to eight digits. The server decides the length (supabase/config.toml says eight), so the app accepts any of
 * them and a server set differently needs no app release.
 */
export const CODE_MIN_LENGTH = 6;
export const CODE_MAX_LENGTH = 8;
/** PRD 5.1: a code works for five minutes. */
export const CODE_LIFE_SECONDS = 300;
/** The code that confirms a new address shares its email with a link, so it lives as long as the link (config.toml otp_expiry). */
export const SIGNUP_CODE_LIFE_SECONDS = 1800;
/** PRD 5.1: five verification attempts per challenge. */
export const MAX_CODE_ATTEMPTS = 5;
/** PRD 5.1: a new code can be asked for after 60 seconds. */
export const RESEND_SECONDS = 60;
/** What a code field keeps: digits only, at most eight, so a pasted "1234 5678" or an autofilled code works. */
export const codeDigits = (input: string): string =>
  input.replace(/\D/g, '').slice(0, CODE_MAX_LENGTH);

export const codeProblem = (input: string): CopyKey | null =>
  new RegExp(`^\\d{${CODE_MIN_LENGTH},${CODE_MAX_LENGTH}}$`).test(input)
    ? null
    : 'authErrCodeFormat';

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
export function codeStatus(
  challenge: Challenge,
  now: number,
  lifeSeconds: number = CODE_LIFE_SECONDS,
): CodeStatus {
  if (challenge.wrong >= MAX_CODE_ATTEMPTS) return 'locked';
  return now - challenge.issuedAt >= lifeSeconds * 1000 ? 'expired' : 'ready';
}
