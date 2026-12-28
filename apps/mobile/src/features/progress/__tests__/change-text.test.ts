import { bodyChangeText, liftChangeText, mostWeekText } from '../change-text';

describe('the day a change counts from', () => {
  const change = (last: string) => ({
    first: { date: '2026-10-19', value: 90 },
    last: { date: last, value: 95 },
  });

  it('is short within one year and says its year across two', () => {
    expect(liftChangeText(change('2026-12-26'), 'kg', '2026-12-27')).toBe('Up 5 kg since 19 Oct');
    // A long range read in January: "19 Oct" alone could be either year's.
    expect(liftChangeText(change('2027-01-02'), 'kg', '2027-01-03')).toBe(
      'Up 5 kg since 19 Oct 2026',
    );
  });

  it('says its year in January even when nothing was measured since the new year', () => {
    const read = '2027-01-10';
    expect(liftChangeText(change('2026-12-20'), 'kg', read)).toBe('Up 5 kg since 19 Oct 2026');
    const units = { weightUnit: 'kg', lengthUnit: 'cm' } as const;
    expect(bodyChangeText('weight', change('2026-12-20'), units, read)).toBe(
      'Up 5 kg since 19 Oct 2026',
    );
  });

  it('the heaviest week says its year when it is read in another', () => {
    const weeks = [
      { week: '2026-12-21', volumeKgReps: 900 },
      { week: '2027-01-04', volumeKgReps: 500 },
    ];
    expect(mostWeekText(weeks, 'kg', '2027-01-06')).toContain('21 Dec 2026');
    expect(
      mostWeekText(
        [...weeks].slice(0, 1).concat({ week: '2026-12-28', volumeKgReps: 1 }),
        'kg',
        '2026-12-30',
      ),
    ).not.toContain('2026');
    // On 1 January the running week still starts in December.
    expect(
      mostWeekText(
        [...weeks].slice(0, 1).concat({ week: '2026-12-28', volumeKgReps: 1 }),
        'kg',
        '2027-01-01',
      ),
    ).toContain('21 Dec 2026');
  });
});
