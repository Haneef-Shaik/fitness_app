import type { Challenge, Standings } from '@/data/gym-challenges-api';
import { commandErrorKey } from '@/features/gym/screens/command-error';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';

// The pure rules of the challenge screens. A challenge's end date is excluded (PRD 17), so people are shown, and type, the day
// before it. Nothing here ranks or counts anything: that is the server's (G22.api).

export const TITLE_KEYS: Readonly<Record<Challenge['title'], CopyKey>> = {
  monthly: 'chlTitleMonthly',
  consistency: 'chlTitleConsistency',
  new_year: 'chlTitleNewYear',
  summer: 'chlTitleSummer',
  monsoon: 'chlTitleMonsoon',
  festive: 'chlTitleFestive',
  winter: 'chlTitleWinter',
  anniversary: 'chlTitleAnniversary',
};

type Adjustment = NonNullable<Standings['you']>['adjustments'][number];

const CAUSE_KEYS: Readonly<Record<Adjustment['cause'], CopyKey>> = {
  occurrence: 'visitCauseOccurrence',
  backdated_freeze: 'visitCauseBackdatedFreeze',
  backdated_cancellation: 'visitCauseBackdatedCancellation',
  age_correction: 'visitCauseAgeCorrection',
  membership_correction: 'visitCauseMembershipCorrection',
  link_correction: 'visitCauseLinkCorrection',
  review_accepted: 'visitCauseReviewAccepted',
  review_rejected: 'visitCauseReviewRejected',
};

export const adjustmentText = (adjustment: Pick<Adjustment, 'localDate' | 'cause'>) =>
  tf('chlAdjusted', {
    date: formatDate(adjustment.localDate),
    cause: t(CAUSE_KEYS[adjustment.cause]),
  });

const DAY = 86_400_000;

/** A real calendar date written YYYY-MM-DD. */
export function isDate(text: string): boolean {
  const ms = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === text;
}
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}
/** Days from `from` up to, and not including, `to`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

export const lastDay = (challenge: { readonly endsOn: string }) => addDays(challenge.endsOn, -1);
export const dateRange = (challenge: { readonly startsOn: string; readonly endsOn: string }) =>
  tf('chlDates', {
    first: formatDate(challenge.startsOn),
    last: formatDate(lastDay(challenge)),
  });

export type Phase = 'upcoming' | 'running' | 'closed';
export function phaseOf(
  challenge: { readonly status: 'active' | 'closed'; readonly startsOn: string },
  today: string,
): Phase {
  if (challenge.status === 'closed') return 'closed';
  return challenge.startsOn > today ? 'upcoming' : 'running';
}

export function phaseText(challenge: Challenge, today: string): string {
  const phase = phaseOf(challenge, today);
  if (phase === 'closed') return t('chlEnded');
  if (phase === 'upcoming') return tf('chlStarts', { date: formatDate(challenge.startsOn) });
  return tf('chlDaysLeft', { count: daysBetween(today, challenge.endsOn) });
}

export const toFinish = (target: number, count: number) => Math.max(0, target - count);

/** The challenge to open first: mine while it runs, else one still open, else the newest. */
export function featured(challenges: readonly Challenge[]): Challenge | undefined {
  return (
    challenges.find((c) => c.status === 'active' && c.you?.enrolled) ??
    challenges.find((c) => c.status === 'active') ??
    challenges.find((c) => c.you?.enrolled) ??
    challenges[0]
  );
}

const HINT_KEYS: Readonly<Record<string, CopyKey>> = {
  challenge_dates_invalid: 'chlErrDates',
  challenge_target_invalid: 'chlErrTarget',
  too_many_challenges: 'chlErrTooMany',
  challenge_closed: 'chlErrClosed',
  archived: 'chlErrArchived',
  not_adult: 'chlErrNotAdult',
  already_enrolled: 'chlErrAlreadyIn',
  not_enrolled: 'chlErrNotIn',
  alias_invalid: 'chlErrAlias',
  freeze_window_closed: 'chlErrFreezeClosed',
  week_not_closed: 'chlErrFreezeClosed',
  token_used: 'chlErrTokenUsed',
  not_eligible: 'chlErrNotEligible',
  code_unknown: 'chlErrCodeUnknown',
  code_revoked: 'chlErrCodeRevoked',
  code_expired: 'chlErrCodeExpired',
  self_referral: 'chlErrSelfReferral',
  already_member: 'chlErrAlreadyMember',
  already_attributed: 'chlErrAttributed',
  referral_voided: 'chlErrVoided',
};

/** Which sentence a refused command is shown as; anything unnamed falls back to the gym screens' general one. */
export function challengeErrorKey(error: unknown): CopyKey {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return (typeof hint === 'string' ? HINT_KEYS[hint] : undefined) ?? commandErrorKey(error);
}

/** A referral code as it is read out at a desk; the server ignores the hyphen. */
export const spokenCode = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;
