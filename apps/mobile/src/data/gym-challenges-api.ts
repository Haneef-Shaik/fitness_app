import { z } from 'zod';
import {
  challengeClosedSchema,
  challengeCommandSchema,
  challengeCreatedSchema,
  challengeJoinedSchema,
  challengeLeftSchema,
  challengeMemberCommandSchema,
  challengesSchema,
  challengeStandingsSchema,
  myReferralsSchema,
  myStreakSchema,
  referralCodeSchema,
  referralCommandSchema,
  referralCorrectedSchema,
  referralRecordedSchema,
  referralRevokedSchema,
  referralsSchema,
  streakDisplaySchema,
  streakFrozenSchema,
} from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';

/**
 * The G22.api reads and commands (contract 0.19.0), each answer checked against its schema: an answer that does not parse is an
 * error, never a half-filled board. Names on a board are the server's masked ones and are passed on untouched. Commands carry the
 * caller's command id, so a retry after no answer is the same command and never a second one.
 */

export type Challenge = z.infer<typeof challengesSchema>['challenges'][number];
export type Standings = z.infer<typeof challengeStandingsSchema>;
export type MyStreak = z.infer<typeof myStreakSchema>;
export type MyReferrals = z.infer<typeof myReferralsSchema>;
export type Referral = z.infer<typeof referralsSchema>['referrals'][number];

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const db = requireBackend() as unknown as {
    rpc(
      fn: string,
      params: Record<string, unknown>,
    ): PromiseLike<{
      data: unknown;
      error: { message: string; code?: string; hint?: string } | null;
      status?: number;
    }>;
  };
  const { data, error, status } = await db.rpc(name, args);
  if (error) {
    // The code and hint choose the sentence a person reads; the server's own message is never shown.
    throw Object.assign(new Error(error.message), {
      code: error.code,
      hint: error.hint,
      status,
    });
  }
  return data;
}

export async function loadChallenges(gymId: string) {
  return challengesSchema.parse(await rpc('gym_challenges_v1', { p_gym: gymId }));
}
export async function loadStandings(gymId: string, challengeId: string): Promise<Standings> {
  return challengeStandingsSchema.parse(
    await rpc('gym_challenge_standings_v1', { p_gym: gymId, p_challenge: challengeId }),
  );
}
export async function loadMyStreak(gymId: string): Promise<MyStreak> {
  return myStreakSchema.parse(await rpc('gym_my_streak_v1', { p_gym: gymId }));
}
export async function loadMyReferrals(gymId: string): Promise<MyReferrals> {
  return myReferralsSchema.parse(await rpc('gym_my_referrals_v1', { p_gym: gymId }));
}
export async function loadReferrals(gymId: string): Promise<readonly Referral[]> {
  return referralsSchema.parse(await rpc('gym_referrals_v1', { p_gym: gymId })).referrals;
}

/** How many ids one read names, so a long referral list never builds a request address the gateway refuses. */
const NAMES_PER_READ = 100;

/** The register names of the given entries, read as staff (row security gives a member nothing here). */
export async function loadMemberNames(
  gymId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = [...new Set(ids)];
  const names = new Map<string, string>();
  for (let start = 0; start < wanted.length; start += NAMES_PER_READ) {
    const { data, error } = await requireBackend()
      .from('gym_members')
      .select('id,name')
      .eq('gym_id', gymId)
      .in('id', wanted.slice(start, start + NAMES_PER_READ));
    if (error) throw error;
    for (const row of data) names.set(row.id, row.name);
  }
  return names;
}

const ANSWERS = {
  'challenge.create': challengeCreatedSchema,
  'challenge.close': challengeClosedSchema,
  'challenge.join': challengeJoinedSchema,
  'challenge.leave': challengeLeftSchema,
  'streak.freeze': streakFrozenSchema,
  'streak.display': streakDisplaySchema,
  'referral.code': referralCodeSchema,
  'referral.code.revoke': referralRevokedSchema,
  'referral.record': referralRecordedSchema,
  'referral.correct': referralCorrectedSchema,
} as const;

async function send<C extends { kind: keyof typeof ANSWERS }>(
  name: string,
  schema: z.ZodType<C>,
  command: { id: string; gymId: string; kind: string; payload: Record<string, unknown> },
) {
  const checked = schema.parse(command);
  return ANSWERS[checked.kind].parse(await rpc(name, { p_command: checked }));
}

export interface CommandInput {
  readonly id: string;
  readonly gymId: string;
  readonly kind: string;
  readonly payload: Record<string, unknown>;
}

/** Owner or manager: open or close a challenge. */
export const challengeCommand = (command: CommandInput) =>
  send('gym_challenge_command_v1', challengeCommandSchema, command);
/** A linked member's own choices: opting in and out, the streak and the referral code. */
export const memberCommand = (command: CommandInput) =>
  send('gym_challenge_member_v1', challengeMemberCommandSchema, command);
/** Staff: record a referral (every role) or correct one (owner or manager). */
export const referralCommand = (command: CommandInput) =>
  send('gym_referral_command_v1', referralCommandSchema, command);
