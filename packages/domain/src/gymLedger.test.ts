import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LedgerConflictError,
  LedgerRuleError,
  addCharge,
  collections,
  emptyLedger,
  memberBalance,
  receiptStatus,
  recordPayment,
  refundPayment,
  reversePayment,
  waiveCharge,
  type Ledger,
} from './gymLedger.ts';

interface Step {
  op: 'payment' | 'reverse' | 'refund' | 'waive' | 'group';
  as?: string;
  member?: string;
  payment?: string;
  start?: number;
  amount?: number;
  afterDue?: Record<string, number>;
  expectStatus?: number;
  members?: string[];
  steps?: Step[];
}
interface Vector {
  id: string;
  title: string;
  charges: Record<string, number>;
  steps: Step[];
  expect: {
    members: Record<string, Record<string, number>>;
    collections: number;
    receipts?: Record<string, string>;
  };
}
const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/finance-13-3.v1.json', import.meta.url), 'utf8'),
) as { vectors: Vector[] };

/** Runs one vector the way the database suite does: a refused step must leave the ledger as it was. */
function run(vector: Vector): Ledger {
  let ledger = emptyLedger;
  for (const [member, amount] of Object.entries(vector.charges))
    ledger = addCharge(ledger, { id: `charge-${member}`, memberId: member, amount });
  const apply = (state: Ledger, step: Step): Ledger => {
    const member = step.member ?? 'A';
    if (step.op === 'payment')
      return recordPayment(state, { id: step.as!, memberId: member, amount: step.amount! });
    if (step.op === 'reverse')
      return reversePayment(state, step.payment!, step.start!, step.amount!);
    if (step.op === 'refund') return refundPayment(state, step.payment!, step.start!, step.amount!);
    if (step.op === 'waive') return waiveCharge(state, `charge-${member}`, step.amount!);
    return step.steps!.reduce(apply, state);
  };
  for (const step of vector.steps) {
    if (step.expectStatus) {
      const before = JSON.stringify(ledger);
      assert.throws(
        () => apply(ledger, step),
        (error: Error & { status?: number }) => error.status === step.expectStatus,
        `${vector.id} expects ${step.expectStatus}`,
      );
      assert.equal(JSON.stringify(ledger), before, 'a refused step changes nothing');
      continue;
    }
    ledger = apply(ledger, step);
    for (const [member, due] of Object.entries(step.afterDue ?? {}))
      assert.equal(memberBalance(ledger, member).due, due, `${vector.id} due after ${step.op}`);
  }
  return ledger;
}

for (const vector of fixture.vectors) {
  test(`PRD 13.3 fixture ${vector.id}: ${vector.title}`, () => {
    const ledger = run(vector);
    for (const [member, expected] of Object.entries(vector.expect.members))
      assert.deepEqual(memberBalance(ledger, member), expected, `${vector.id} member ${member}`);
    assert.equal(collections(ledger), vector.expect.collections);
    for (const [payment, status] of Object.entries(vector.expect.receipts ?? {}))
      assert.equal(receiptStatus(ledger, payment), status);
  });
}

test('the fixture file holds the seven worked fixtures', () => {
  assert.deepEqual(
    fixture.vectors.map((v) => v.id),
    ['13.3-1', '13.3-2', '13.3-3', '13.3-4', '13.3-5', '13.3-6', '13.3-7'],
  );
});

test('a correction group that fails halfway changes nothing', () => {
  let ledger = addCharge(emptyLedger, { id: 'c', memberId: 'A', amount: 100000 });
  ledger = recordPayment(ledger, { id: 'p', memberId: 'A', amount: 100000 });
  const before = JSON.stringify(ledger);
  const group = () => waiveCharge(reversePayment(ledger, 'p', 0, 100000), 'c', 999_999_999);
  assert.throws(group, LedgerRuleError);
  assert.equal(JSON.stringify(ledger), before, 'the input ledger is never mutated');
});

test('refund and reversal of overlapping principal conflict; disjoint portions both stand', () => {
  let ledger = addCharge(emptyLedger, { id: 'c', memberId: 'A', amount: 100000 });
  ledger = recordPayment(ledger, { id: 'p', memberId: 'A', amount: 100000 });
  const refunded = refundPayment(ledger, 'p', 80000, 20000);
  assert.throws(() => reversePayment(refunded, 'p', 90000, 10000), LedgerConflictError);
  assert.throws(() => refundPayment(refunded, 'p', 70000, 10001), LedgerConflictError);
  const both = reversePayment(refunded, 'p', 0, 10000);
  assert.equal(memberBalance(both, 'A').principal, 70000);
  assert.equal(receiptStatus(both, 'p'), 'partly_reversed');
});

test('payments settle the oldest open charge first and split across charges', () => {
  let ledger = addCharge(emptyLedger, { id: 'c1', memberId: 'A', amount: 30000 });
  ledger = addCharge(ledger, { id: 'c2', memberId: 'A', amount: 50000 });
  ledger = addCharge(ledger, { id: 'other', memberId: 'B', amount: 70000 });
  ledger = recordPayment(ledger, { id: 'p', memberId: 'A', amount: 60000 });
  assert.deepEqual(ledger.payments[0]!.allocations, [
    { chargeId: 'c1', start: 0, end: 30000 },
    { chargeId: 'c2', start: 30000, end: 60000 },
  ]);
  assert.equal(memberBalance(ledger, 'A').due, 20000);
  assert.equal(memberBalance(ledger, 'B').due, 70000, 'another member is untouched');
  const partial = reversePayment(ledger, 'p', 20000, 20000);
  assert.deepEqual(partial.payments[0]!.allocations, [
    { chargeId: 'c1', start: 0, end: 20000 },
    { chargeId: 'c2', start: 40000, end: 60000 },
  ]);
});

test('bad input is a rule error, not a conflict', () => {
  const ledger = addCharge(emptyLedger, { id: 'c', memberId: 'A', amount: 1000 });
  assert.throws(() => addCharge(ledger, { id: 'c', memberId: 'A', amount: 5 }), LedgerRuleError);
  assert.throws(() => addCharge(ledger, { id: 'x', memberId: 'A', amount: 0.5 }));
  assert.throws(
    () => recordPayment(ledger, { id: 'p', memberId: 'A', amount: 0 }),
    LedgerRuleError,
  );
  const paid = recordPayment(ledger, { id: 'p', memberId: 'A', amount: 1000 });
  assert.throws(() => recordPayment(paid, { id: 'p', memberId: 'A', amount: 5 }), LedgerRuleError);
  assert.throws(() => reversePayment(paid, 'nope', 0, 1), LedgerRuleError);
  assert.throws(() => reversePayment(paid, 'p', 0, 1001), LedgerRuleError);
  assert.throws(() => reversePayment(paid, 'p', -1, 5), LedgerRuleError);
  assert.throws(() => waiveCharge(paid, 'c', 1), LedgerRuleError, 'nothing is due');
  assert.throws(() => waiveCharge(paid, 'nope', 1), LedgerRuleError);
  assert.throws(() => receiptStatus(paid, 'nope'), LedgerRuleError);
  assert.equal(new LedgerConflictError('x').status, 409);
  assert.equal(new LedgerRuleError('x').status, 422);
});
