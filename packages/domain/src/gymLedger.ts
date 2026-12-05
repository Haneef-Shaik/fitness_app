import { paise } from './finance.ts';

// A pure reference ledger for the PRD 13.3 worked fixtures (AC35). It is not the server: the server's commands are the authority,
// and packages/domain/fixtures/finance-13-3.v1.json drives both this model and scripts/backend/verify-gym-finance.mjs, so a
// disagreement between them fails a test. Every operation returns a new ledger and never changes its input; a refused operation
// throws and leaves the caller's ledger as it was, which is what an atomic correction group needs.

export class LedgerConflictError extends Error {
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = 'LedgerConflictError';
  }
}
export class LedgerRuleError extends Error {
  readonly status = 422;
  constructor(message: string) {
    super(message);
    this.name = 'LedgerRuleError';
  }
}

export interface LedgerCharge {
  readonly id: string;
  readonly memberId: string;
  /** The charge after any waiver. */
  readonly amount: number;
}
/** Part of a payment's principal [start, end) that settles a charge. */
export interface LedgerAllocation {
  readonly chargeId: string;
  readonly start: number;
  readonly end: number;
}
export interface LedgerEvent {
  readonly type: 'refund' | 'reversal';
  readonly start: number;
  readonly amount: number;
}
export interface LedgerPayment {
  readonly id: string;
  readonly memberId: string;
  readonly amount: number;
  readonly allocations: readonly LedgerAllocation[];
  readonly events: readonly LedgerEvent[];
}
export interface Ledger {
  readonly charges: readonly LedgerCharge[];
  readonly payments: readonly LedgerPayment[];
}
export interface MemberBalance {
  readonly charges: number;
  readonly principal: number;
  readonly allocated: number;
  readonly credit: number;
  readonly due: number;
}
export const emptyLedger: Ledger = Object.freeze({ charges: [], payments: [] });

const length = (a: { start: number; end: number }) => a.end - a.start;
const allocatedTo = (ledger: Ledger, chargeId: string) =>
  ledger.payments.reduce(
    (sum, p) =>
      sum + p.allocations.filter((a) => a.chargeId === chargeId).reduce((s, a) => s + length(a), 0),
    0,
  );
const dueOf = (ledger: Ledger, charge: LedgerCharge) =>
  charge.amount - allocatedTo(ledger, charge.id);

export function addCharge(ledger: Ledger, charge: LedgerCharge): Ledger {
  paise.parse(charge.amount);
  if (ledger.charges.some((c) => c.id === charge.id)) throw new LedgerRuleError('Charge ID used');
  return { ...ledger, charges: [...ledger.charges, charge] };
}

/** A payment settles the oldest open charges of the member first; what is left over is credit. */
export function recordPayment(
  ledger: Ledger,
  payment: { id: string; memberId: string; amount: number },
): Ledger {
  if (!Number.isSafeInteger(payment.amount) || payment.amount < 1)
    throw new LedgerRuleError('A payment is at least one paisa');
  if (ledger.payments.some((p) => p.id === payment.id))
    throw new LedgerRuleError('Payment ID used');
  let offset = 0;
  const allocations: LedgerAllocation[] = [];
  for (const charge of ledger.charges.filter((c) => c.memberId === payment.memberId)) {
    const take = Math.min(dueOf(ledger, charge), payment.amount - offset);
    if (take > 0) {
      allocations.push({ chargeId: charge.id, start: offset, end: offset + take });
      offset += take;
    }
  }
  return {
    ...ledger,
    payments: [...ledger.payments, { ...payment, allocations, events: [] }],
  };
}

function correct(
  ledger: Ledger,
  type: LedgerEvent['type'],
  paymentId: string,
  start: number,
  amount: number,
): Ledger {
  const payment = ledger.payments.find((p) => p.id === paymentId);
  if (!payment) throw new LedgerRuleError('Unknown payment');
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(amount) || start < 0 || amount < 1)
    throw new LedgerRuleError('Choose a portion of the payment');
  const end = start + amount;
  if (end > payment.amount) throw new LedgerRuleError('The portion is beyond the payment');
  // A portion of principal is refunded or reversed once, never both: overlapping ranges are a conflict (409).
  if (payment.events.some((e) => start < e.start + e.amount && e.start < end))
    throw new LedgerConflictError('This portion was already refunded or reversed');
  const allocations = payment.allocations.flatMap((a) => {
    const parts = [
      { ...a, end: Math.min(a.end, start) },
      { ...a, start: Math.max(a.start, end) },
    ];
    return parts.filter((p) => p.end > p.start);
  });
  const next: LedgerPayment = {
    ...payment,
    allocations,
    events: [...payment.events, { type, start, amount }],
  };
  return { ...ledger, payments: ledger.payments.map((p) => (p === payment ? next : p)) };
}
export const reversePayment = (ledger: Ledger, paymentId: string, start: number, amount: number) =>
  correct(ledger, 'reversal', paymentId, start, amount);
export const refundPayment = (ledger: Ledger, paymentId: string, start: number, amount: number) =>
  correct(ledger, 'refund', paymentId, start, amount);

/** A waiver reduces what is owed on a charge, never below what has been allocated to it. */
export function waiveCharge(ledger: Ledger, chargeId: string, amount: number): Ledger {
  const charge = ledger.charges.find((c) => c.id === chargeId);
  if (!charge) throw new LedgerRuleError('Unknown charge');
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > dueOf(ledger, charge))
    throw new LedgerRuleError('A waiver is at most what is still due');
  return {
    ...ledger,
    charges: ledger.charges.map((c) => (c === charge ? { ...c, amount: c.amount - amount } : c)),
  };
}

export function memberBalance(ledger: Ledger, memberId: string): MemberBalance {
  const charges = ledger.charges.filter((c) => c.memberId === memberId);
  const payments = ledger.payments.filter((p) => p.memberId === memberId);
  const chargeTotal = charges.reduce((s, c) => s + c.amount, 0);
  const principal = payments.reduce(
    (s, p) => s + p.amount - p.events.reduce((e, x) => e + x.amount, 0),
    0,
  );
  const allocated = payments.reduce(
    (s, p) => s + p.allocations.reduce((a, x) => a + length(x), 0),
    0,
  );
  return {
    charges: chargeTotal,
    principal,
    allocated,
    credit: principal - allocated,
    due: chargeTotal - allocated,
  };
}
/** Collections: payments received, less reversals and actual refunds (PRD 13.5). */
export function collections(ledger: Ledger): number {
  return ledger.payments.reduce(
    (s, p) => s + p.amount - p.events.reduce((e, x) => e + x.amount, 0),
    0,
  );
}
/** A receipt stays on record; its status is derived, never edited. */
export function receiptStatus(
  ledger: Ledger,
  paymentId: string,
): 'valid' | 'partly_reversed' | 'reversed' {
  const payment = ledger.payments.find((p) => p.id === paymentId);
  if (!payment) throw new LedgerRuleError('Unknown payment');
  const reversed = payment.events
    .filter((e) => e.type === 'reversal')
    .reduce((s, e) => s + e.amount, 0);
  return reversed === 0 ? 'valid' : reversed >= payment.amount ? 'reversed' : 'partly_reversed';
}
