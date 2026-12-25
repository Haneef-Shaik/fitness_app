import { useState } from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { renderThemed } from '@/features/auth/__tests__/support';
import { DateField } from '../DateField';
import {
  dayAllowed,
  daysInMonth,
  monthAllowed,
  monthCells,
  shiftMonth,
  yearPage,
} from '../date-grid';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const MIN = '1900-01-01';
const MAX = '2026-12-25';

describe('the calendar arithmetic', () => {
  it('knows leap years', () => {
    expect([daysInMonth(2000, 2), daysInMonth(1900, 2), daysInMonth(2024, 2)]).toEqual([
      29, 28, 29,
    ]);
  });

  it('lays a month out from Monday, in whole weeks', () => {
    const cells = monthCells(1995, 8); // 1 August 1995 was a Tuesday
    expect(cells.slice(0, 3)).toEqual([null, 1, 2]);
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(cells.length % 7).toBe(0);
  });

  it('pages years so a page always holds the year asked for', () => {
    expect(yearPage(2001)[0]).toBe(2000);
    expect(yearPage(1999)).toContain(1999);
    expect(yearPage(1999)).toHaveLength(20);
  });

  it('allows the first and last day of the range and nothing outside it', () => {
    expect(dayAllowed(1900, 1, 1, MIN, MAX)).toBe(true);
    expect(dayAllowed(2026, 12, 25, MIN, MAX)).toBe(true);
    expect(dayAllowed(2026, 12, 26, MIN, MAX)).toBe(false);
    expect(monthAllowed(1899, 12, MIN, MAX)).toBe(false);
    expect(monthAllowed(2026, 12, MIN, MAX)).toBe(true);
  });

  it('steps months across a year end', () => {
    expect(shiftMonth(1999, 12, 1)).toEqual({ year: 2000, month: 1 });
    expect(shiftMonth(2000, 1, -1)).toEqual({ year: 1999, month: 12 });
  });
});

describe('DateField', () => {
  beforeEach(() => setCurrentLocale('en'));
  afterEach(() => setCurrentLocale(undefined));

  const changed = jest.fn();
  function Host({ start = '' }: { start?: string }) {
    const [value, setValue] = useState(start);
    return (
      <DateField
        label="Date of birth"
        placeholder="Choose a date"
        value={value}
        min={MIN}
        max={MAX}
        openYear={2001}
        onChange={(next) => {
          changed(next);
          setValue(next);
        }}
      />
    );
  }
  const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
  const disabled = (label: string) =>
    screen.getByLabelText(label).props.accessibilityState.disabled === true;
  beforeEach(() => changed.mockClear());

  it('takes a date in three taps, year then month then day, and shows it in words', async () => {
    await renderThemed(<Host />);
    press('Date of birth, Choose a date');
    press('2004');
    press('February');
    press('29 February 2004');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledWith('2004-02-29');
    expect(screen.getByLabelText('Date of birth, 29 February 2004')).toBeTruthy();
    expect(screen.queryByLabelText('28 February 2004')).toBeNull(); // the sheet closed itself
  });

  it('pages back to older years and stops at the first', async () => {
    await renderThemed(<Host />);
    press('Date of birth, Choose a date');
    for (let i = 0; i < 5; i++) press(t('dateEarlierYears'));
    expect(disabled(t('dateEarlierYears'))).toBe(true);
    press('1900');
    press('January');
    press('1 January 1900');
    expect(changed).toHaveBeenCalledWith('1900-01-01');
  });

  it('offers no year, month or day after the last date', async () => {
    await renderThemed(<Host start="2026-12-01" />);
    press('Date of birth, 1 December 2026');
    expect(disabled('26 December 2026')).toBe(true);
    expect(disabled('25 December 2026')).toBe(false);
    expect(disabled(t('dateNextMonth'))).toBe(true);
    press(`${t('dateChooseYear')}: 2026`);
    expect(screen.queryByLabelText('2027')).toBeNull();
    press('2026');
    expect(disabled('December')).toBe(false);
  });

  it('reopens on the chosen day, and closing changes nothing', async () => {
    await renderThemed(<Host start="1995-08-12" />);
    press('Date of birth, 12 August 1995');
    expect(screen.getByLabelText('12 August 1995').props.accessibilityState.selected).toBe(true);
    press(t('close'));
    expect(changed).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('12 August 1995')).toBeNull();
  });
});
