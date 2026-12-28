import { setCurrentLocale } from '@/lib/i18n';
import { endedLine } from '../renewal-words';

afterEach(() => setCurrentLocale('en'));

describe('how long ago a membership ended', () => {
  test.each([
    [{ lastIncluded: '2026-12-26', daysOverdue: 1 }, 'Ended yesterday'],
    [{ lastIncluded: '2026-12-25', daysOverdue: 2 }, 'Ended 2 days ago · 25 Dec'],
    // Another year is said, or 28 Dec could be read as this one's.
    [{ lastIncluded: '2026-12-28', daysOverdue: 6 }, 'Ended 6 days ago · 28 Dec 2026'],
  ])('%j reads %s', (renewal, words) => {
    expect(endedLine(renewal)).toBe(words);
  });

  test('speaks Hindi', () => {
    setCurrentLocale('hi');
    expect(endedLine({ lastIncluded: '2026-12-25', daysOverdue: 2 })).toMatch(/^2 दिन पहले/);
  });
});
