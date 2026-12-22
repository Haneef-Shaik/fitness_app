import { z } from 'zod';
import { id, localDate, timestamp } from './models.ts';
import { ELIGIBILITY_CAUSES, eligibilityReasonSchema } from './gymVisits.ts';

// The wire shapes and the pure rules of G22.api: optional attendance challenges, the private ordinary streak and referrals (PRD 17;
// AC25, AC39). The server (supabase/migrations/20261226090000 and 20261226090100) is the authority. The rules here are the TypeScript
// reference of the SQL functions and are tested against the same fixture files (packages/domain/fixtures/challenge-ranking,
// challenge-display-name and streak-weeks). Nothing here carries a phone number, an email, a note or any training, nutrition or body
// detail; a referral has no name either, and the only text a person types is a letters-only alias about themselves (H1).

export const CHALLENGE_TITLES = [
  'monthly',
  'consistency',
  'new_year',
  'summer',
  'monsoon',
  'festive',
  'winter',
  'anniversary',
] as const;
export type ChallengeTitle = (typeof CHALLENGE_TITLES)[number];

export const CHALLENGE_RULES = Object.freeze({
  rankRule: 'count_desc_time_reached_asc_stable_id',
  /** The name shown when neither a safe alias nor a safe account name exists. */
  fallbackName: 'Member',
  maxDays: 92,
  maxOpen: 5,
  defaultTarget: 12,
  /** Eligible dates in a Monday to Sunday week that make a streak week. */
  streakWeekDays: 3,
  /** A freeze is applied within this many days of the week closing. */
  freezeWindowDays: 7,
  aliasMin: 2,
  aliasMax: 24,
});

export const REFERRAL_CORRECTION_REASONS = [
  'wrong_code',
  'duplicate',
  'self_referral',
  'not_authorised',
  'entered_in_error',
] as const;
export const REFERRAL_STAGES = ['lead', 'joined', 'linked'] as const;

/** Every hint a route of this module answers a refusal with (PostgREST `hint`). */
export const CHALLENGE_ROUTE_HINTS = [
  'invalid_input',
  'challenge_title_invalid',
  'challenge_dates_invalid',
  'challenge_target_invalid',
  'challenge_exists',
  'too_many_challenges',
  'challenge_closed',
  'archived',
  'not_adult',
  'already_enrolled',
  'not_enrolled',
  'alias_invalid',
  'week_not_closed',
  'freeze_window_closed',
  'week_not_missed',
  'already_frozen',
  'token_used',
  'not_eligible',
  'code_unknown',
  'code_revoked',
  'code_expired',
  'self_referral',
  'already_member',
  'already_attributed',
  'referral_exists',
  'referral_voided',
] as const;

// ---------------------------------------------------------------- pure rules

export interface ChallengeEntry {
  id: string;
  count: number;
  reachedAt: string | null;
}

/** Counted visits descending, then the time the count was reached ascending (never reached last), then the stable id. */
export function rankChallengeEntries<T extends ChallengeEntry>(
  entries: readonly T[],
): (T & { rank: number })[] {
  const when = (e: ChallengeEntry) =>
    e.reachedAt === null ? Number.POSITIVE_INFINITY : Date.parse(e.reachedAt);
  const byId = (a: ChallengeEntry, b: ChallengeEntry) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return [...entries]
    .sort((a, b) => b.count - a.count || (when(a) === when(b) ? byId(a, b) : when(a) - when(b)))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

// The same character classes as private.challenge_alias_valid and private.challenge_display_name.
const LATIN = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F';
const LETTER = `${LATIN}\\u0900-\\u0963`;
const ALIAS_PATTERN = new RegExp(`^[${LETTER}][${LETTER} '-]{1,23}$`, 'u');
/** The first name as a board shows it: letters only, and it may end in a dot as an initial does. */
const FIRST_NAME = new RegExp(`^[${LETTER}][${LETTER}'-]{0,29}\\.?$`, 'u');
/** A letter that can stand as an initial: no combining mark. */
const INITIAL = new RegExp(`^[${LATIN}\\u0904-\\u0939\\u0958-\\u0961]$`, 'u');
/** Spaces only: a tab or a line break is not tidied away, so the character rules refuse it. */
const tidy = (text: string) => text.replace(/ +/g, ' ').replace(/^ | $/g, '');

/** A safe alias: letters (Latin or Devanagari), spaces, apostrophes and hyphens; so never a phone number or an address. */
export function challengeAliasValid(alias: string): boolean {
  return ALIAS_PATTERN.test(tidy(alias));
}

/**
 * The alias, or else the first name and last initial of the member's own account name. Only those two parts are shown, and when either
 * is not plain letters (a number, an address, a link, a control or an unusual space) the name is "Member".
 */
export function challengeDisplayName(accountName: string, alias: string | null): string {
  const chosen = tidy(alias ?? '');
  if (ALIAS_PATTERN.test(chosen)) return chosen;
  const parts = tidy(accountName).split(' ');
  const first = parts[0] ?? '';
  if (!FIRST_NAME.test(first)) return CHALLENGE_RULES.fallbackName;
  if (parts.length === 1) return first;
  const initial = [...(parts.at(-1) ?? '')][0] ?? '';
  return INITIAL.test(initial) ? `${first} ${initial}.` : CHALLENGE_RULES.fallbackName;
}

export interface StreakWeek {
  eligibleDays: number;
  frozen: boolean;
}

/** Closed weeks, newest first: a met week counts, a frozen week keeps the run and adds nothing, anything else ends it. */
export function streakLength(weeks: readonly StreakWeek[]): number {
  let length = 0;
  for (const week of weeks) {
    if (week.eligibleDays >= CHALLENGE_RULES.streakWeekDays) length += 1;
    else if (!week.frozen) break;
  }
  return length;
}

/** The month (its first day) a week's freeze token belongs to: the month of the Sunday that closes the week. */
export function streakTokenMonth(weekStart: string): string {
  const ms = Date.parse(`${weekStart}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || Number.isNaN(ms))
    throw new Error(`Not a valid date: ${weekStart}`);
  if (new Date(ms).getUTCDay() !== 1) throw new Error('A week starts on a Monday');
  return `${new Date(ms + 6 * 86_400_000).toISOString().slice(0, 7)}-01`;
}

// ---------------------------------------------------------------- commands

const commandId = id;
const gymId = id;
const command = <K extends string, P extends z.ZodType>(kind: K, payload: P) =>
  z.object({ id: commandId, gymId, kind: z.literal(kind), payload }).strict();

/** A nickname a member types about themselves (letters only). */
export const challengeAliasSchema = z.string().refine(challengeAliasValid, 'Use 2 to 24 letters');
const referralCode = z.string().min(10).max(19);

export const challengeCommandSchema = z.discriminatedUnion('kind', [
  command(
    'challenge.create',
    z
      .object({
        challengeId: id,
        title: z.enum(CHALLENGE_TITLES).optional(),
        startsOn: localDate.optional(),
        endsOn: localDate.optional(),
        target: z.number().int().min(1).max(CHALLENGE_RULES.maxDays).optional(),
      })
      .strict(),
  ),
  command('challenge.close', z.object({ challengeId: id }).strict()),
]);

export const challengeMemberCommandSchema = z.discriminatedUnion('kind', [
  command(
    'challenge.join',
    z
      .object({
        challengeId: id,
        noticeVersion: z.string().min(1).max(40),
        alias: challengeAliasSchema.optional(),
      })
      .strict(),
  ),
  command('challenge.leave', z.object({ challengeId: id }).strict()),
  command('streak.freeze', z.object({ weekStart: localDate }).strict()),
  command('streak.display', z.object({ hidden: z.boolean() }).strict()),
  command('referral.code', z.object({}).strict()),
  command('referral.code.revoke', z.object({}).strict()),
]);

export const referralCommandSchema = z.discriminatedUnion('kind', [
  command(
    'referral.record',
    z.object({ referralId: id, code: referralCode, memberId: id }).strict(),
  ),
  command(
    'referral.correct',
    z.discriminatedUnion('action', [
      z
        .object({
          referralId: id,
          action: z.literal('void'),
          reason: z.enum(REFERRAL_CORRECTION_REASONS),
        })
        .strict(),
      z
        .object({
          referralId: id,
          action: z.literal('reassign'),
          reason: z.enum(REFERRAL_CORRECTION_REASONS),
          code: referralCode,
          replacementId: id,
        })
        .strict(),
    ]),
  ),
]);

// ---------------------------------------------------------------- command answers

export const challengeCreatedSchema = z
  .object({
    challengeId: id,
    title: z.enum(CHALLENGE_TITLES),
    startsOn: localDate,
    endsOn: localDate,
    target: z.number().int().positive(),
  })
  .strict();
export const challengeClosedSchema = z.object({ challengeId: id, closedAt: timestamp }).strict();
export const challengeJoinedSchema = z
  .object({
    challengeId: id,
    enrolled: z.literal(true),
    joinedAt: timestamp,
    alias: z.string().nullable(),
  })
  .strict();
export const challengeLeftSchema = z
  .object({ challengeId: id, enrolled: z.literal(false) })
  .strict();
export const streakFrozenSchema = z
  .object({ weekStart: localDate, status: z.literal('frozen') })
  .strict();
export const streakDisplaySchema = z.object({ hidden: z.boolean() }).strict();
export const referralCodeSchema = z
  .object({ code: z.string().length(10), created: z.boolean() })
  .strict();
export const referralRevokedSchema = z.object({ revoked: z.boolean() }).strict();
export const referralRecordedSchema = z
  .object({ referralId: id, memberId: id, stage: z.enum(REFERRAL_STAGES) })
  .strict();
export const referralCorrectedSchema = z
  .object({ referralId: id, action: z.enum(['void', 'reassign']), replacementId: id.nullable() })
  .strict();

// ---------------------------------------------------------------- reads

const count = z.number().int().nonnegative();
const challengeFields = {
  id,
  title: z.enum(CHALLENGE_TITLES),
  startsOn: localDate,
  endsOn: localDate,
  target: z.number().int().positive(),
  status: z.enum(['active', 'closed']),
  closedAt: timestamp.nullable(),
};
const totals = { participants: count, countedVisits: count, reachedTarget: count };
/** A visit that was eligible when recorded and is not now: the recorded cause and reasons (never free text). */
export const challengeAdjustmentSchema = z
  .object({
    localDate,
    cause: z.enum(ELIGIBILITY_CAUSES),
    reasons: z.array(eligibilityReasonSchema),
  })
  .strict();

export const challengesSchema = z
  .object({
    viewer: z.enum(['staff', 'member']),
    challenges: z.array(
      z
        .object({
          ...challengeFields,
          ...totals,
          you: z
            .object({
              enrolled: z.boolean(),
              joinedAt: timestamp.nullable(),
              alias: z.string().nullable(),
            })
            .strict()
            .nullable(),
        })
        .strict(),
    ),
  })
  .strict();

const standingRow = {
  rank: z.number().int().positive(),
  displayName: z.string().min(1),
  count,
  isYou: z.boolean(),
};
export const challengeStandingsSchema = z
  .object({
    challenge: z.object(challengeFields).strict(),
    rule: z.literal(CHALLENGE_RULES.rankRule),
    summary: z.object(totals).strict(),
    rows: z.array(
      z.union([
        // What another member sees: no member id and no time of anyone's visit.
        z.object(standingRow).strict(),
        // What an owner or manager sees.
        z.object({ ...standingRow, memberId: id, reachedAt: timestamp.nullable() }).strict(),
      ]),
    ),
    you: z
      .object({
        rank: z.number().int().positive(),
        displayName: z.string().min(1),
        count,
        reachedAt: timestamp.nullable(),
        adjustments: z.array(challengeAdjustmentSchema),
      })
      .strict()
      .nullable(),
  })
  .strict();

const streakWeekSchema = z
  .object({
    weekStart: localDate,
    eligibleDays: count,
    status: z.enum(['met', 'missed', 'frozen']),
  })
  .strict();
export const myStreakSchema = z
  .object({
    hidden: z.boolean(),
    streak: z
      .object({
        weeks: count,
        current: z
          .object({
            weekStart: localDate,
            eligibleDays: count,
            target: z.literal(CHALLENGE_RULES.streakWeekDays),
            partial: z.literal(true),
          })
          .strict(),
        recent: z.array(streakWeekSchema),
        freezeWeek: localDate.nullable(),
        adjustments: z.array(challengeAdjustmentSchema),
      })
      .strict()
      .nullable(),
  })
  .strict();

export const myReferralsSchema = z
  .object({
    code: z.string().length(10).nullable(),
    counts: z.object({ lead: count, joined: count, linked: count }).strict(),
  })
  .strict();

export const referralsSchema = z
  .object({
    referrals: z.array(
      z
        .object({
          id,
          referrerMemberId: id,
          memberId: id,
          stage: z.enum(REFERRAL_STAGES),
          recordedAt: timestamp,
          joinedAt: timestamp.nullable(),
          linkedAt: timestamp.nullable(),
          voided: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict();
