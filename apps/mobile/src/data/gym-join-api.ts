import * as Crypto from 'expo-crypto';
import type { z } from 'zod';
import {
  inviteCodeForm,
  inviteCodeShapeOk,
  joinCommandResultSchema,
  joinCommandSchema,
  joinMatchCodeForm,
  joinRequestListSchema,
  joinRequestResultSchema,
  joinStatusListSchema,
  joinWithdrawResultSchema,
} from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';
import { GYM_JOIN_NOTICE_VERSION } from './gym-link-api';

// G18.join: joining a gym without a verified phone (PRD 14.1, 16.1). The member asks with the invite code and shows the 6-digit code it
// answers to the gym; an owner or manager confirms with that code. Every answer is parsed against the published contract, and neither the
// invite code nor the match code is ever logged.

export type JoinRequest = z.infer<typeof joinRequestResultSchema>;
export type MyJoinRequest = z.infer<typeof joinStatusListSchema>[number];
export type StaffJoinRequest = z.infer<typeof joinRequestListSchema>[number];
export type JoinDecision = z.infer<typeof joinCommandResultSchema>;

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error, status } = await requireBackend().rpc(name as never, args as never);
  if (error)
    throw Object.assign(new Error(error.message), {
      code: error.code,
      hint: error.hint,
      status,
    });
  return data;
}

/** The server's reason for refusing a command (`already_linked`, `request_expired`, ...), or null. */
export function joinFailureHint(error: unknown): string | null {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return typeof hint === 'string' && hint !== '' ? hint : null;
}

/**
 * Whether this account has no confirmed phone number, so the gym must confirm it (the phone claim cannot work). Not knowing answers
 * false: the claim is then tried first and the server's `phone_unverified` answer leads here anyway.
 */
export async function needsStaffConfirmation(): Promise<boolean> {
  try {
    const { data } = await requireBackend().auth.getSession();
    const user = data.session?.user;
    return user ? !(user.phone && user.phone_confirmed_at) : false;
  } catch {
    return false;
  }
}

export async function requestJoin(code: string, shareEmail: boolean): Promise<JoinRequest> {
  if (!inviteCodeShapeOk(code)) return { status: 'rejected', reason: 'invalid' };
  return joinRequestResultSchema.parse(
    await call('gym_join_request_v1', {
      p_token: inviteCodeForm(code),
      p_notice: GYM_JOIN_NOTICE_VERSION,
      p_share_email: shareEmail,
    }),
  );
}

export async function loadMyJoinRequests(): Promise<MyJoinRequest[]> {
  return joinStatusListSchema.parse(await call('gym_join_status_v1', {}));
}

export async function withdrawJoin(requestId: string): Promise<void> {
  joinWithdrawResultSchema.parse(await call('gym_join_withdraw_v1', { p_request: requestId }));
}

export async function loadJoinRequests(gymId: string): Promise<StaffJoinRequest[]> {
  return joinRequestListSchema.parse(await call('gym_join_requests_v1', { p_gym: gymId }));
}

async function command(
  gymId: string,
  kind: string,
  payload: Record<string, unknown>,
  id: string,
): Promise<JoinDecision> {
  const value = joinCommandSchema.parse({ id, gymId, kind, payload });
  return joinCommandResultSchema.parse(await call('gym_join_command_v1', { p_command: value }));
}

/** A retry of the same confirm uses the same `commandId`, so the server counts a wrong code once. */
export const confirmJoin = (
  gymId: string,
  requestId: string,
  matchCode: string,
  commandId: string = Crypto.randomUUID(),
) =>
  command(gymId, 'join.confirm', { requestId, matchCode: joinMatchCodeForm(matchCode) }, commandId);

export const declineJoin = (gymId: string, requestId: string) =>
  command(gymId, 'join.decline', { requestId }, Crypto.randomUUID());

export const unlinkMember = (gymId: string, memberId: string, expectedRevision: number) =>
  command(gymId, 'member.unlink', { memberId, expectedRevision }, Crypto.randomUUID());
