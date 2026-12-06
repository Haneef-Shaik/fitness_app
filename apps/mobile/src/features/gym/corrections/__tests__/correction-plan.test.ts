import {
  memberBalance,
  recordPayment,
  reversePayment,
  addCharge,
  emptyLedger,
} from '@fitlog/domain';
import {
  chargesStillDue,
  freePortion,
  previewReversal,
  previewWaiver,
  refundablePayments,
  type CorrectionAccount,
} from '../correction-plan';

const M = 'm1';
const account = (overrides: Partial<CorrectionAccount> = {}): CorrectionAccount => ({
  charges: [{ id: 'c1', amountPaise: 100000 }],
  adjustments: [],
  payments: [{ id: 'p1', amountPaise: 150000 }],
  allocations: [{ paymentId: 'p1', chargeId: 'c1', deltaPaise: 100000 }],
  principalEvents: [],
  ...overrides,
});

describe('freePortion: the first part of a payment not yet reversed or refunded', () => {
  test('takes from the end of the payment, where the unallocated credit sits', () => {
    expect(freePortion(150000, [], 50000)).toBe(100000);
    expect(freePortion(150000, [], 150000)).toBe(0);
  });
  test('stops short of an earlier correction at the end', () => {
    expect(freePortion(150000, [{ start: 100000, amountPaise: 50000 }], 20000)).toBe(80000);
  });
  test('finds a gap between two corrections when the end is taken', () => {
    expect(
      freePortion(
        150000,
        [
          { start: 0, amountPaise: 10000 },
          { start: 60000, amountPaise: 90000 },
        ],
        50000,
      ),
    ).toBe(10000);
  });
  test('is null when nothing that large is left', () => {
    expect(freePortion(150000, [{ start: 0, amountPaise: 120000 }], 40000)).toBeNull();
    expect(freePortion(150000, [], 150001)).toBeNull();
    expect(freePortion(150000, [], 0)).toBeNull();
  });
});

describe('refundablePayments', () => {
  test('lists what is left of each payment after corrections, newest ledger order kept', () => {
    const list = refundablePayments(
      account({
        payments: [
          { id: 'p1', amountPaise: 150000 },
          { id: 'p2', amountPaise: 20000 },
        ],
        principalEvents: [{ paymentId: 'p1', start: 0, amountPaise: 150000 }],
      }),
    );
    expect(list).toEqual([{ id: 'p2', amountPaise: 20000, remainingPaise: 20000 }]);
  });
});

describe('previewReversal matches the reference ledger the server vectors use (PRD 13.3)', () => {
  function reference(reverse?: number) {
    let ledger = addCharge(emptyLedger, { id: 'c1', memberId: M, amount: 100000 });
    ledger = recordPayment(ledger, { id: 'p1', memberId: M, amount: 150000 });
    if (reverse) ledger = reversePayment(ledger, 'p1', 150000 - reverse, reverse);
    return memberBalance(ledger, M);
  }

  test.each([20000, 50000, 60000, 150000])(
    'reversing %i paise gives the same due and credit',
    (amount) => {
      const preview = previewReversal(account(), 'p1', amount);
      const expected = reference(amount);
      expect(preview).toMatchObject({
        dueAfterPaise: expected.due,
        creditAfterPaise: expected.credit,
      });
    },
  );

  test('before the correction it shows the balance as it stands', () => {
    const preview = previewReversal(account(), 'p1', 20000);
    expect(preview).toMatchObject({ dueBeforePaise: 0, creditBeforePaise: 50000 });
  });

  test('more than is left of the payment has no preview', () => {
    expect(previewReversal(account(), 'p1', 150001)).toBeNull();
    expect(previewReversal(account(), 'nope', 1)).toBeNull();
    expect(previewReversal(account(), 'p1', 0)).toBeNull();
  });

  test('a portion already reversed is not offered again', () => {
    const corrected = account({
      principalEvents: [{ paymentId: 'p1', start: 0, amountPaise: 150000 }],
    });
    expect(previewReversal(corrected, 'p1', 1)).toBeNull();
  });

  test('says which part of the payment it will take', () => {
    const corrected = account({
      principalEvents: [{ paymentId: 'p1', start: 120000, amountPaise: 30000 }],
    });
    expect(previewReversal(corrected, 'p1', 20000)?.principalStartPaise).toBe(100000);
  });
});

describe('waivers', () => {
  test('lists charges still due, after adjustments and payments', () => {
    expect(chargesStillDue(account())).toEqual([]);
    const open = account({ allocations: [{ paymentId: 'p1', chargeId: 'c1', deltaPaise: 30000 }] });
    expect(chargesStillDue(open)).toEqual([{ id: 'c1', duePaise: 70000 }]);
    const adjusted = account({
      allocations: [],
      adjustments: [{ chargeId: 'c1', deltaPaise: -10000 }],
    });
    expect(chargesStillDue(adjusted)).toEqual([{ id: 'c1', duePaise: 90000 }]);
  });

  test('previews the due after a waiver, at most what is still due', () => {
    const open = account({ allocations: [], payments: [] });
    expect(previewWaiver(open, 'c1', 25000)).toEqual({
      dueBeforePaise: 100000,
      dueAfterPaise: 75000,
    });
    expect(previewWaiver(open, 'c1', 100000)?.dueAfterPaise).toBe(0);
    expect(previewWaiver(open, 'c1', 100001)).toBeNull();
    expect(previewWaiver(open, 'c1', 0)).toBeNull();
    expect(previewWaiver(open, 'nope', 5)).toBeNull();
  });
});
