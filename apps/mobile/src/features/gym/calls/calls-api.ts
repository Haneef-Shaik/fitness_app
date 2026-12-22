import { z } from 'zod';
import {
  alertCommandResultSchema,
  alertCommandSchema,
  callsSchema,
  type AlertCommand,
  type RetentionCalls,
} from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';

/**
 * The G20.api reads and commands of today's calls, each answer checked against the contract. The lists carry ids only, so the names and
 * numbers are read from the register: those three columns of the listed members and nothing else (no notes, email or money).
 */

const memberSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  number: z.number().int(),
  phone: z.string().nullable(),
});
export type CallMember = z.infer<typeof memberSchema>;

export interface TodaysCalls {
  readonly calls: RetentionCalls;
  readonly members: ReadonlyMap<string, CallMember>;
}

/** Ids per register read, so a long list never makes a request the server refuses. */
const MEMBERS_PER_READ = 100;

function listedMemberIds(calls: RetentionCalls): readonly string[] {
  const lists = [calls.overdueRenewals, calls.absenceHigh, calls.absenceLow, calls.praise];
  return [...new Set(lists.flatMap((list) => list.map((entry) => entry.memberId)))];
}

async function readMembers(gymId: string, ids: readonly string[]) {
  const members = new Map<string, CallMember>();
  for (let start = 0; start < ids.length; start += MEMBERS_PER_READ) {
    const { data, error } = await requireBackend()
      .from('gym_members')
      .select('id,name,number,phone')
      .eq('gym_id', gymId)
      .in('id', ids.slice(start, start + MEMBERS_PER_READ));
    if (error) throw error;
    for (const member of z.array(memberSchema).parse(data)) members.set(member.id, member);
  }
  return members;
}

export async function loadCalls(gymId: string): Promise<TodaysCalls> {
  const { data, error } = await requireBackend().rpc('gym_calls_v1', { p_gym: gymId });
  if (error) throw error;
  const calls = callsSchema.parse(data);
  return { calls, members: await readMembers(gymId, listedMemberIds(calls)) };
}

export async function sendAlertCommand(command: AlertCommand) {
  const checked = alertCommandSchema.parse(command);
  const { data, error } = await requireBackend().rpc('gym_alert_command_v1', {
    p_command: checked,
  });
  if (error) throw error;
  return alertCommandResultSchema.parse(data);
}
