/**
 * Previews of a money correction before it is sent (PRD 13.3). The server decides and appends the correction;
 * this only shows what the member's dues and credit will be, from the same rules as the reference ledger in
 * the domain package (`gymLedger`): a reversal or refund of A paise takes A from the payment's principal, and
 * the allocation that no longer has principal behind it is released back to the charge.
 */
export interface CorrectionAccount {
  readonly charges: readonly { readonly id: string; readonly amountPaise: number }[];
  readonly adjustments: readonly { readonly chargeId: string; readonly deltaPaise: number }[];
  readonly payments: readonly { readonly id: string; readonly amountPaise: number }[];
  readonly allocations: readonly {
    readonly paymentId: string;
    readonly chargeId: string;
    readonly deltaPaise: number;
  }[];
  readonly principalEvents: readonly {
    readonly paymentId: string;
    readonly start: number;
    readonly amountPaise: number;
  }[];
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/**
 * The start of a free portion of `amount` paise inside a payment, or null when none is left. The portion is taken
 * from the END of the last free stretch: the allocated principal sits at the front of a payment and unallocated
 * credit at the back, so a correction takes credit first, as the server does.
 */
export function freePortion(
  paymentPaise: number,
  events: readonly { readonly start: number; readonly amountPaise: number }[],
  amount: number,
): number | null {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > paymentPaise) return null;
  const taken = [...events].sort((a, b) => a.start - b.start);
  const gaps: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const event of taken) {
    if (event.start > cursor) gaps.push({ start: cursor, end: event.start });
    cursor = Math.max(cursor, event.start + event.amountPaise);
  }
  if (paymentPaise > cursor) gaps.push({ start: cursor, end: paymentPaise });
  const fit = [...gaps].reverse().find((gap) => gap.end - gap.start >= amount);
  return fit ? fit.end - amount : null;
}

const eventsOf = (account: CorrectionAccount, paymentId: string) =>
  account.principalEvents.filter((e) => e.paymentId === paymentId);

export function refundablePayments(account: CorrectionAccount) {
  return account.payments
    .map((p) => ({
      id: p.id,
      amountPaise: p.amountPaise,
      remainingPaise: p.amountPaise - sum(eventsOf(account, p.id).map((e) => e.amountPaise)),
    }))
    .filter((p) => p.remainingPaise > 0);
}

const chargeTotal = (account: CorrectionAccount) =>
  sum(account.charges.map((c) => c.amountPaise)) +
  sum(account.adjustments.map((a) => a.deltaPaise));
const allocatedTotal = (account: CorrectionAccount) =>
  sum(account.allocations.map((a) => a.deltaPaise));
const principalTotal = (account: CorrectionAccount) =>
  sum(account.payments.map((p) => p.amountPaise)) -
  sum(account.principalEvents.map((e) => e.amountPaise));

export interface ReversalPreview {
  readonly principalStartPaise: number;
  readonly dueBeforePaise: number;
  readonly dueAfterPaise: number;
  readonly creditBeforePaise: number;
  readonly creditAfterPaise: number;
}

export function previewReversal(
  account: CorrectionAccount,
  paymentId: string,
  amountPaise: number,
): ReversalPreview | null {
  const payment = account.payments.find((p) => p.id === paymentId);
  if (!payment) return null;
  const events = eventsOf(account, paymentId);
  const start = freePortion(payment.amountPaise, events, amountPaise);
  if (start === null) return null;
  const available = payment.amountPaise - sum(events.map((e) => e.amountPaise));
  if (amountPaise > available) return null;
  const used = sum(
    account.allocations.filter((a) => a.paymentId === paymentId).map((a) => a.deltaPaise),
  );
  const release = Math.max(used - (available - amountPaise), 0);
  const allocatedAfter = allocatedTotal(account) - release;
  return {
    principalStartPaise: start,
    dueBeforePaise: chargeTotal(account) - allocatedTotal(account),
    dueAfterPaise: chargeTotal(account) - allocatedAfter,
    creditBeforePaise: principalTotal(account) - allocatedTotal(account),
    creditAfterPaise: principalTotal(account) - amountPaise - allocatedAfter,
  };
}

/** Charges with money still due on them: the charge after adjustments, less what payments have settled. */
export function chargesStillDue(account: CorrectionAccount) {
  return account.charges
    .map((c) => ({
      id: c.id,
      duePaise:
        c.amountPaise +
        sum(account.adjustments.filter((a) => a.chargeId === c.id).map((a) => a.deltaPaise)) -
        sum(account.allocations.filter((a) => a.chargeId === c.id).map((a) => a.deltaPaise)),
    }))
    .filter((c) => c.duePaise > 0);
}

export function previewWaiver(account: CorrectionAccount, chargeId: string, amountPaise: number) {
  const charge = chargesStillDue(account).find((c) => c.id === chargeId);
  if (
    !charge ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise < 1 ||
    amountPaise > charge.duePaise
  ) {
    return null;
  }
  const dueBefore = chargeTotal(account) - allocatedTotal(account);
  return { dueBeforePaise: dueBefore, dueAfterPaise: dueBefore - amountPaise };
}
