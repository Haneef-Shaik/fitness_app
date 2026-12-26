import { setCurrentLocale } from '@/lib/i18n';
import { pauseDates } from '../pause-words';

beforeEach(() => setCurrentLocale('en'));

test('a pause runs to the day before the member is back', () => {
  expect(pauseDates('2026-12-26', '2027-01-02')).toBe('26 Dec 2026 to 1 Jan 2027');
});

test('a pause of one day is that day, not a range from it to itself', () => {
  expect(pauseDates('2026-12-26', '2026-12-27')).toBe('26 Dec 2026');
});
