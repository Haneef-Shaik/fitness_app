import * as Crypto from 'expo-crypto';
import { queueGymCommand, type GymAuthority } from '@/data/gym-outbox';
import type { MemberStore } from '@/data/member-store';
import { assertRosterFresh } from '../roster/roster-store';

/**
 * A staff visit mark (PRD 15.1, 20.1.1). The time is stamped now and never again: a mark that syncs two hours later still says when
 * the member was at the desk. From the downloaded roster (offline) it needs a roster at most 24 hours old and says when that roster
 * was synced (the server checks the same rule against the visit's own time); with the server as the proof of the role it needs no
 * roster. A cached role is never authority at the server: the sync sends the command and the server checks the current role.
 */
export async function markVisit(
  store: MemberStore,
  input: {
    readonly gymId: string;
    readonly memberId: string;
    readonly authority: GymAuthority;
    readonly now?: () => number;
    readonly visitId?: string;
    readonly operationId?: string;
  },
): Promise<string> {
  const now = input.now ?? Date.now;
  const at = now();
  const fromRoster = input.authority.source === 'roster';
  // Checked against the clock of the mark, so the same instant is the time of the visit and the time the roster must cover.
  const roster = fromRoster
    ? assertRosterFresh(store, { userId: store.profile.id, gymId: input.gymId }, at)
    : null;
  return queueGymCommand(
    store,
    input.gymId,
    'visit.record',
    {
      memberId: input.memberId,
      visitId: input.visitId ?? Crypto.randomUUID(),
      occurredAt: new Date(at).toISOString(),
      ...(roster ? { rosterSyncedAt: roster.syncedAt } : {}),
    },
    input.operationId,
    input.authority.source === 'roster'
      ? { source: 'roster', userId: input.authority.userId, now }
      : input.authority,
  );
}
