import { planCodeFrom, planFormProblems } from '../plan-form';

test('a plan code is made from the name and avoids the ones in use', () => {
  expect(planCodeFrom('Monthly', [])).toBe('MONTHLY');
  expect(planCodeFrom('3 months + trainer', [])).toBe('3MONTHSTRAINER');
  expect(planCodeFrom('Monthly', ['MONTHLY'])).toBe('MONTHLY2');
  expect(planCodeFrom('Monthly', ['monthly', 'MONTHLY2'])).toBe('MONTHLY3');
  expect(planCodeFrom('मासिक', [])).toBe('PLAN');
  expect(planCodeFrom('', [])).toBe('');
});

const good = {
  name: 'Monthly',
  code: 'MON',
  fee: '1500',
  duration: '1',
  unit: 'months',
  freeze: '7',
};
test('a complete plan has no problem', () => expect(planFormProblems(good)).toEqual({}));

test('each bad value names its own field', () => {
  expect(
    planFormProblems({ ...good, name: ' ', fee: 'abc', duration: '1.5', freeze: '400' }),
  ).toEqual({
    name: 'deskNameNeeded',
    fee: 'deskPlanPriceBad',
    duration: 'deskPlanLengthBad',
    freeze: 'deskPlanPauseBad',
  });
  expect(planFormProblems({ ...good, duration: '0' })).toEqual({ duration: 'deskPlanLengthBad' });
  expect(planFormProblems({ ...good, fee: '0' })).toEqual({});
});
