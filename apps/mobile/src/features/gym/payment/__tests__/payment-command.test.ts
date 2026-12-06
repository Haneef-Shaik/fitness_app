import { buildPaymentPayload, conflictKind, paymentPreview } from '../payment-command';

const BASE = {
  memberId: '11111111-1111-4111-8111-111111111111',
  expectedRevision: 4,
  paymentId: '22222222-2222-4222-8222-222222222222',
  amountPaise: 150000,
  method: 'upi',
  receivedAt: '2026-12-06T07:00:00.000Z',
  reference: 'UTR-1',
  note: '',
} as const;

describe('buildPaymentPayload (AC21, G17.api F2)', () => {
  test('front desk never sends the duplicate-review key, not even as false', () => {
    const payload = buildPaymentPayload('front_desk', BASE);
    expect(Object.keys(payload)).not.toContain('reviewDuplicateReference');
    expect(payload).toMatchObject({ amountPaise: 150000, method: 'upi', reference: 'UTR-1' });
  });

  test.each(['owner', 'manager'] as const)(
    '%s sends a real boolean, false until it has reviewed',
    (role) => {
      expect(buildPaymentPayload(role, BASE).reviewDuplicateReference).toBe(false);
      expect(
        buildPaymentPayload(role, { ...BASE, reviewDuplicateReference: true })
          .reviewDuplicateReference,
      ).toBe(true);
    },
  );

  test('front desk cannot turn the review on by passing it', () => {
    const payload = buildPaymentPayload('front_desk', { ...BASE, reviewDuplicateReference: true });
    expect(Object.keys(payload)).not.toContain('reviewDuplicateReference');
  });

  test('carries the revision the screen read, so a stale screen is refused by the server', () => {
    expect(buildPaymentPayload('owner', BASE).expectedRevision).toBe(4);
  });

  test('does not modify the input', () => {
    const input = { ...BASE };
    buildPaymentPayload('owner', input);
    expect(input).toEqual(BASE);
  });
});

describe('conflictKind: the server hint decides, never the message text', () => {
  test('a duplicate reference is told apart by its hint', () => {
    expect(conflictKind('duplicate_reference')).toBe('duplicate_reference');
  });
  test.each(['stale_revision', undefined, null, '', 'something_else', 'DUPLICATE_REFERENCE'])(
    'hint %p is a changed balance (stale)',
    (hint) => {
      expect(conflictKind(hint)).toBe('stale');
    },
  );
});

describe('paymentPreview', () => {
  test('puts the money against the dues first and keeps the rest as credit', () => {
    expect(paymentPreview({ due: 100000, credit: 0 }, 150000)).toEqual({
      dueAfter: 0,
      creditAfter: 50000,
    });
    expect(paymentPreview({ due: 100000, credit: 2000 }, 40000)).toEqual({
      dueAfter: 60000,
      creditAfter: 2000,
    });
  });

  test('never shows a negative due', () => {
    expect(paymentPreview({ due: 0, credit: 0 }, 5000)).toEqual({ dueAfter: 0, creditAfter: 5000 });
  });
});
