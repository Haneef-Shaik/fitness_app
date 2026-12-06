import type { StaffRole } from '@/shell/workspace';

export interface PaymentInput {
  readonly memberId: string;
  readonly expectedRevision: number;
  readonly paymentId: string;
  readonly amountPaise: number;
  readonly method: string;
  readonly receivedAt: string;
  readonly reference: string;
  readonly note: string;
  /** Set only after an owner or manager reviewed a possible duplicate reference. */
  readonly reviewDuplicateReference?: boolean;
}

/**
 * The `payment.record` payload. A front-desk payload leaves `reviewDuplicateReference` out altogether: the server
 * refuses the key in any spelling from front desk (G17.api finding F2), so a duplicate reference is reviewed by an
 * owner or manager. Owner and manager always send a real boolean.
 */
export function buildPaymentPayload(role: StaffRole, input: PaymentInput): Record<string, unknown> {
  const { reviewDuplicateReference, ...rest } = input;
  return role === 'front_desk'
    ? { ...rest }
    : { ...rest, reviewDuplicateReference: reviewDuplicateReference === true };
}

/**
 * A conflict on a payment is either a changed balance or a reference the gym already has. The server names the second
 * with the hint `duplicate_reference`; every other conflict (a stale revision, or the freeze and import conflicts, which
 * carry no hint) is a changed balance. The message text is never read.
 */
export function conflictKind(hint: string | null | undefined): 'duplicate_reference' | 'stale' {
  return hint === 'duplicate_reference' ? 'duplicate_reference' : 'stale';
}

/** What the member owes and holds after a received amount: dues first, the rest as credit. */
export function paymentPreview(
  balance: { readonly due: number; readonly credit: number },
  amountPaise: number,
): { readonly dueAfter: number; readonly creditAfter: number } {
  return {
    dueAfter: Math.max(0, balance.due - amountPaise),
    creditAfter: balance.credit + Math.max(0, amountPaise - balance.due),
  };
}
