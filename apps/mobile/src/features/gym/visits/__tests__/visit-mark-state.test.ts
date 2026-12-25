import { markedToday } from '../visit-mark-state';

const GYM = '11111111-1111-4111-8111-111111111111';
const ASHA = '33333333-3333-4333-8333-333333333301';
const now = Date.parse('2026-12-25T06:00:00Z');
const op = (over: object = {}) =>
  ({
    id: 'op-1',
    gymId: GYM,
    kind: 'visit.record',
    status: 'confirmed',
    payload: { memberId: ASHA, occurredAt: '2026-12-25T05:00:00.000Z' },
    ...over,
  }) as never;
const of = (operations: readonly never[]) =>
  markedToday(operations, { gymId: GYM, memberId: ASHA, timezone: 'Asia/Kolkata', now });

test('a mark made today is found whether it is waiting, accepted or refused', () => {
  expect(of([op()])?.status).toBe('confirmed');
  expect(of([op({ status: 'pending' })])?.status).toBe('pending');
  expect(of([op({ status: 'rejected' })])?.status).toBe('rejected');
});

test('the latest mark is the one that speaks', () => {
  const late = { memberId: ASHA, occurredAt: '2026-12-25T05:30:00.000Z' };
  expect(of([op({ status: 'rejected' }), op({ id: 'op-2', payload: late })])?.status).toBe(
    'confirmed',
  );
});

test('another gym, another member, a payment and yesterday in the gym’s own time are not it', () => {
  expect(of([op({ gymId: 'other' })])).toBeNull();
  expect(
    of([op({ payload: { memberId: 'x', occurredAt: '2026-12-25T05:00:00.000Z' } })]),
  ).toBeNull();
  expect(of([op({ kind: 'payment.record' })])).toBeNull();
  // 23:59 on the 24th in Kolkata, although it is already the 24th 18:29 in UTC.
  expect(
    of([op({ payload: { memberId: ASHA, occurredAt: '2026-12-24T18:29:00.000Z' } })]),
  ).toBeNull();
  // 00:01 on the 25th in Kolkata.
  expect(
    of([op({ payload: { memberId: ASHA, occurredAt: '2026-12-24T18:31:00.000Z' } })]),
  ).not.toBeNull();
});
