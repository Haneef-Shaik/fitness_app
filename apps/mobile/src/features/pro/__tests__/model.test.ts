import { setCurrentLocale } from '@/lib/i18n';
import { periodLabel, priceLine, proViewOf, trialLabel } from '../model';
import { storedMark } from '../use-pro';
import { product, proStatus } from './pro-fixtures';

jest.mock('@/lib/supabase', () => ({ requireBackend: jest.fn(), supabase: null }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
jest.mock('@/data/MemberProvider', () => ({ useMember: jest.fn() }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));

beforeEach(() => setCurrentLocale('en'));

test.each([
  ['day', 1, 'a day', '1 day free trial'],
  ['day', 7, 'every 7 days', '7 days free trial'],
  ['week', 1, 'a week', '1 week free trial'],
  ['week', 2, 'every 2 weeks', '2 weeks free trial'],
  ['month', 1, 'a month', '1 month free trial'],
  ['month', 3, 'every 3 months', '3 months free trial'],
  ['year', 1, 'a year', '1 year free trial'],
  ['year', 2, 'every 2 years', '2 years free trial'],
] as const)('a %s period of %d reads "%s" and "%s"', (unit, count, per, trial) => {
  expect(periodLabel({ unit, count })).toBe(per);
  expect(trialLabel({ unit, count })).toBe(trial);
});

test('the price line is the store’s price with its period', () => {
  expect(priceLine(product({ price: 'STAND-IN 1' }))).toBe('STAND-IN 1 a month');
});

test('an entitled account is never offered a purchase, whatever the phone remembers', () => {
  for (const mark of ['none', 'verifying', 'pending', 'conflict', 'refused'] as const)
    expect(proViewOf({ status: proStatus('grace'), error: null, mark }).kind).toBe('manage');
});

test('an unconfirmed purchase comes before any offer, also after Pro has ended', () => {
  for (const mark of ['verifying', 'pending', 'conflict', 'refused'] as const)
    expect(proViewOf({ status: proStatus('expired'), error: null, mark }).kind).toBe(mark);
});

test('without a status nothing is offered', () => {
  expect(proViewOf({ status: null, error: null, mark: 'none' })).toEqual({ kind: 'loading' });
  expect(proViewOf({ status: null, error: 'failed', mark: 'none' })).toEqual({
    kind: 'unreadable',
    error: 'failed',
  });
});

test('only a known mark is read back from the phone', () => {
  expect(storedMark({ mark: 'verifying' })).toBe('verifying');
  for (const odd of [undefined, null, 'verifying', {}, { mark: 'pro_active' }])
    expect(storedMark(odd)).toBe('none');
});
