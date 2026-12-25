import { setupSteps } from '../setup-steps';

const done = (plans: number, members: number, payments: number) =>
  setupSteps({ plans, members, payments }).map((s) => s.done);

test('a new gym has a plan, a member and a payment to add, in that order', () => {
  expect(setupSteps({ plans: 0, members: 0, payments: 0 })).toEqual([
    { step: 'plan', done: false },
    { step: 'members', done: false },
    { step: 'payment', done: false },
  ]);
});

test('each step is ticked by its own record, whatever the order they were done in', () => {
  expect(done(1, 0, 0)).toEqual([true, false, false]);
  expect(done(0, 3, 0)).toEqual([false, true, false]);
  expect(done(1, 1, 1)).toEqual([true, true, true]);
});

test('a payment is always a member’s, so it settles the member step', () => {
  expect(done(0, 0, 1)).toEqual([false, true, true]);
});
