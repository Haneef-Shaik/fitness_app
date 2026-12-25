import type { GymOperation } from '@/data/gym-outbox';
import type { CopyKey } from '@/lib/i18n';

const REFUSAL: Readonly<Record<string, CopyKey>> = {
  role_revoked: 'visitRefusedRoleRevoked',
  link_revoked: 'visitRefusedLinkRevoked',
  roster_stale: 'visitRefusedRosterStale',
  future_time: 'visitRefusedFutureTime',
  invalid_input: 'visitRefusedInvalid',
};

/** Why the server did not take a mark, in the app's own words; never the server's message. */
export const refusalKey = (operation: Pick<GymOperation, 'reason'>): CopyKey =>
  REFUSAL[operation.reason ?? ''] ?? 'visitRefusedOther';
