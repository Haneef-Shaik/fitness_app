import type { OfferBlocker, OfferStatus } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';
import { commandErrorKey } from '../screens/command-error';

type Hint = OfferBlocker | (typeof import('@fitlog/domain').OFFER_HINTS)[number];

/** Which sentence each contract code is shown as. Each table is exhaustive: a new code in the contract fails the type check. */
export const BLOCKER_KEYS: Readonly<Record<OfferBlocker, CopyKey>> = {
  gym_offboarded: 'gpBlock_gym_offboarded',
  template_archived: 'gpBlock_template_archived',
  member_archived: 'gpBlock_member_archived',
  not_linked: 'gpBlock_not_linked',
  not_adult: 'gpBlock_not_adult',
  offer_pending: 'gpBlock_offer_pending',
};

export const HINT_KEYS: Readonly<Record<Hint, CopyKey>> = {
  ...BLOCKER_KEYS,
  version_changed: 'gpHint_version_changed',
  offer_id_used: 'gpHint_offer_id_used',
  already_accepted: 'gpHint_already_accepted',
  already_declined: 'gpHint_already_declined',
  offer_withdrawn: 'gpHint_offer_withdrawn',
  exercise_unavailable: 'gpHint_exercise_unavailable',
  template_exists: 'gpHint_template_exists',
  too_many_templates: 'gpHint_too_many_templates',
  version_unknown: 'gpHint_version_unknown',
  copy_missing: 'gpHint_copy_missing',
};

export const STATUS_KEYS: Readonly<Record<OfferStatus, CopyKey>> = {
  pending: 'gpStatus_pending',
  accepted: 'gpStatus_accepted',
  declined: 'gpStatus_declined',
  withdrawn: 'gpStatus_withdrawn',
};

export const LINE_KEYS = {
  pending: 'gpLine_pending',
  accepted: 'gpLine_accepted',
  declined: 'gpLine_declined',
  withdrawn: 'gpLine_withdrawn',
} as const satisfies Record<OfferStatus, CopyKey>;

/** A refused command by its stable hint; anything else like every other gym command. The server's words are never shown. */
export function offerErrorKey(error: unknown): CopyKey {
  const hint = (error as { hint?: unknown } | null)?.hint;
  if (typeof hint === 'string' && Object.prototype.hasOwnProperty.call(HINT_KEYS, hint)) {
    return HINT_KEYS[hint as Hint];
  }
  return commandErrorKey(error);
}
