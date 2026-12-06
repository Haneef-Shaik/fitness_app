import { GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { excelSerialToIso, rowsFromTable, type TableRow } from '../table';

const header = (...cells: string[]): TableRow => ({ row: 1, cells });

describe('rowsFromTable', () => {
  test('keeps the row numbers of the person’s own file, gaps and all', () => {
    const result = rowsFromTable([
      header('name', 'phone'),
      { row: 5, cells: ['Asha', '9876543210'] },
      { row: 9, cells: ['Ravi', '9876543211'] },
    ]);
    expect(result.ok && result.rows.map((r) => r.row)).toEqual([5, 9]);
  });

  test('the header is the first row with anything in it, not necessarily row 1', () => {
    const result = rowsFromTable([
      { row: 1, cells: ['', ''] },
      { row: 2, cells: ['Name', 'Phone'] },
      { row: 3, cells: ['Asha', '9876543210'] },
    ]);
    expect(result.ok && result.rows).toEqual([{ row: 3, name: 'Asha', phone: '9876543210' }]);
  });

  test('a phone that a spreadsheet turned into a rounded number is flagged on its row, never imported', () => {
    const result = rowsFromTable([
      header('name', 'phone'),
      { row: 2, cells: ['Asha', '9.87654E+09'] },
      { row: 3, cells: ['Ravi', '9.8765432E9'] },
      { row: 4, cells: ['Meena', '9876543210'] },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.issues).toEqual([
      { row: 2, code: 'PHONE_STORED_AS_NUMBER' },
      { row: 3, code: 'PHONE_STORED_AS_NUMBER' },
    ]);
    expect(result.rows.map((r) => r.phone)).toEqual(['', '', '9876543210']);
  });

  test('a numeric phone cell with a decimal point is flagged, a whole number is kept as its digits', () => {
    const result = rowsFromTable([
      header('name', 'phone'),
      { row: 2, cells: ['Asha', '9876543210.5'], numeric: [1] },
      { row: 3, cells: ['Ravi', '9876543211'], numeric: [1] },
      { row: 4, cells: ['Meena', '9876543212.5'] },
    ]);
    if (!result.ok) throw new Error('expected rows');
    expect(result.issues.map((i) => i.row)).toEqual([2, 4]);
    expect(result.rows[1]?.phone).toBe('9876543211');
    // The same text in a text cell is also a number written with decimals (a dot is not a separator before one or two
    // digits), so it is the same refusal, not "11 digits" (attempt 4: this used to be read as 11 digits, PHONE_TOO_LONG).
    expect(result.issues[1]?.code).toBe('PHONE_STORED_AS_NUMBER');
    expect(result.rows[2]?.phone).toBe('');
  });

  test('a rounded number in another column is not mistaken for a phone', () => {
    const result = rowsFromTable([
      header('name', 'opening_due'),
      { row: 2, cells: ['Asha', '1.5E+3'] },
    ]);
    expect(result.ok && result.issues).toEqual([]);
    expect(result.ok && result.rows[0]?.opening_due).toBe('1.5E+3');
  });

  test('a date serial in a numeric date cell becomes YYYY-MM-DD, in a text cell it is left alone', () => {
    const result = rowsFromTable([
      header('name', 'joined_on', 'starts_on', 'ends_on'),
      { row: 2, cells: ['Asha', '46023', '46023.5', '46023'], numeric: [1, 2], dated: [1, 2] },
    ]);
    expect(result.ok && result.rows[0]).toEqual({
      row: 2,
      name: 'Asha',
      joined_on: '2026-01-01',
      starts_on: '2026-01-01',
      ends_on: '46023',
    });
  });

  test('a plain number in a date column (no date style) is left as written for the server to refuse, never read as a date', () => {
    // 25000 is 1968-06-11 as a serial; a spreadsheet cell with no date format holding it is an amount or an id.
    const result = rowsFromTable([
      header('name', 'joined_on', 'starts_on', 'ends_on'),
      { row: 2, cells: ['Asha', '25000', '46023', '25000'], numeric: [1, 2, 3], dated: [2] },
    ]);
    expect(result.ok && result.rows[0]).toEqual({
      row: 2,
      name: 'Asha',
      joined_on: '25000',
      starts_on: '2026-01-01',
      ends_on: '25000',
    });
  });

  test('a cell listed as dated but not as a number is text and is left as written', () => {
    const result = rowsFromTable([
      header('name', 'joined_on'),
      { row: 2, cells: ['Asha', '46023'], dated: [1] },
    ]);
    expect(result.ok && result.rows[0]?.joined_on).toBe('46023');
  });

  test('a dated number outside the three date columns is left as written', () => {
    const result = rowsFromTable([
      header('name', 'opening_due', 'plan_code'),
      { row: 2, cells: ['Asha', '46023', '46023'], numeric: [1, 2], dated: [1, 2] },
    ]);
    expect(result.ok && [result.rows[0]?.opening_due, result.rows[0]?.plan_code]).toEqual([
      '46023',
      '46023',
    ]);
  });

  test('a number cell with no mention of dates at all is not a date, in either system', () => {
    for (const date1904 of [false, true]) {
      const result = rowsFromTable(
        [header('name', 'joined_on'), { row: 2, cells: ['Asha', '46023'], numeric: [1] }],
        { date1904 },
      );
      expect(result.ok && result.rows[0]?.joined_on).toBe('46023');
    }
  });

  test('refuses a file with no recognisable header, however many rows it has', () => {
    expect(rowsFromTable([{ row: 1, cells: ['9876543210', 'Asha'] }])).toEqual({
      ok: false,
      problem: 'noNameColumn',
    });
    expect(rowsFromTable([])).toEqual({ ok: false, problem: 'empty' });
    expect(rowsFromTable([{ row: 1, cells: ['', ' '] }])).toEqual({ ok: false, problem: 'empty' });
  });

  test('a row longer than the header is refused with its row number, a shorter one is padded', () => {
    expect(rowsFromTable([header('name'), { row: 7, cells: ['Asha', 'extra'] }])).toEqual({
      ok: false,
      problem: 'ragged',
      row: 7,
    });
    const short = rowsFromTable([header('name', 'phone'), { row: 2, cells: ['Asha'] }]);
    expect(short.ok && short.rows[0]).toEqual({ row: 2, name: 'Asha', phone: '' });
  });

  test('an empty cell past the header is not "extra"', () => {
    const result = rowsFromTable([header('name'), { row: 2, cells: ['Asha', '', ' '] }]);
    expect(result.ok && result.rows).toEqual([{ row: 2, name: 'Asha' }]);
  });

  test('stops at the row limit without building the rest', () => {
    const rows: TableRow[] = Array.from({ length: GYM_IMPORT_ROW_MAX + 1 }, (_, i) => ({
      row: i + 2,
      cells: [`M${i}`],
    }));
    expect(rowsFromTable([header('name'), ...rows])).toEqual({ ok: false, problem: 'tooManyRows' });
    expect(rowsFromTable([header('name'), ...rows.slice(1)]).ok).toBe(true);
  });
});

describe('excelSerialToIso', () => {
  test.each([
    [46023, '2026-01-01'],
    [45658, '2025-01-01'],
    [61, '1900-03-01'],
    [60, null],
    [59, '1900-02-28'],
    [1, '1900-01-01'],
    [0, null],
    [2958465, '9999-12-31'],
    [2958466, null],
    [-5, null],
  ])('serial %p is %p', (serial, iso) => {
    expect(excelSerialToIso(serial)).toBe(iso);
  });
});

describe('excelSerialToIso in the 1904 system', () => {
  test.each([
    [0, '1904-01-01'],
    [59, '1904-02-29'],
    [60, '1904-03-01'],
    [1461, '1908-01-01'],
    [44561, '2026-01-01'],
    [46023, '2030-01-02'],
    [2957003, '9999-12-31'],
    [2957004, null],
    [-1, null],
  ])('serial %p is %p', (serial, iso) => {
    expect(excelSerialToIso(serial, true)).toBe(iso);
  });

  test('the two systems are 1,462 days apart for the same day', () => {
    expect(excelSerialToIso(46023, false)).toBe('2026-01-01');
    expect(excelSerialToIso(46023 - 1462, true)).toBe('2026-01-01');
  });
});

describe('dates in a spreadsheet are read correctly or left for the server to refuse', () => {
  const dates = (cell: string, numeric: boolean, date1904 = false) => {
    const result = rowsFromTable(
      [
        header('name', 'joined_on'),
        { row: 2, cells: ['Asha', cell], ...(numeric ? { numeric: [1], dated: [1] } : {}) },
      ],
      { date1904 },
    );
    return result.ok ? result.rows[0]?.joined_on : result;
  };
  const serialOf = (year: number, month: number, day: number) =>
    Math.round((Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000);

  test('a 1904 workbook reads its serials from 1904, not 1900 (no silent 1,462-day shift)', () => {
    expect(dates('44561', true, true)).toBe('2026-01-01');
    expect(dates('46023', true, true)).toBe('2030-01-02');
    expect(dates('46023', true, false)).toBe('2026-01-01');
  });

  test('a time of day is dropped, never rounded up to the next day', () => {
    expect(dates('46023.75', true)).toBe('2026-01-01');
    expect(dates('46022.99999', true)).toBe('2025-12-31');
  });

  test('a number that is not plausibly a date (a year, 20260101, a small count) is left as written', () => {
    for (const cell of ['2026', '20260101', '-5', '1', '12', '0'])
      expect(dates(cell, true)).toBe(cell);
  });

  test('only dates from 1950 to 2100 are taken from a number', () => {
    const first = serialOf(1950, 1, 1);
    const last = serialOf(2100, 12, 31);
    expect(dates(String(first), true)).toBe('1950-01-01');
    expect(dates(String(first - 1), true)).toBe(String(first - 1));
    expect(dates(String(last), true)).toBe('2100-12-31');
    expect(dates(String(last + 1), true)).toBe(String(last + 1));
  });

  test('a date written as text is never reinterpreted: DD/MM, MM/DD, two-digit years, date and time', () => {
    for (const cell of [
      '01/02/2026',
      '1-2-26',
      '26-01-01',
      '2026-01-01 10:30:00',
      '1 Jan 2026',
      '01.02.2026',
    ]) {
      expect(dates(cell, false)).toBe(cell);
      // Even if the file stored it as a number-looking cell, a non-number is not converted.
      expect(dates(cell, true)).toBe(cell);
    }
  });

  test('an ISO date in a text cell is unchanged', () => {
    expect(dates('2026-01-01', false)).toBe('2026-01-01');
  });
});

describe('phone numbers are reshaped only where unambiguous', () => {
  const phone = (cell: string, numeric = false) => {
    const result = rowsFromTable([
      header('name', 'phone'),
      { row: 2, cells: ['Asha', cell], ...(numeric ? { numeric: [1] } : {}) },
    ]);
    if (!result.ok) throw new Error('refused');
    return { phone: result.rows[0]?.phone, issues: result.issues.map((i) => i.code) };
  };

  test.each([
    ['98765 43210', '9876543210'],
    ['+91 98765 43210', '9876543210'],
    ['+91-98765-43210', '9876543210'],
    ['+91 (98765) 43210', '9876543210'],
    ['(+91) 98765.43210', '9876543210'],
    ['91 98765 43210', '9876543210'],
    ['919876543210', '9876543210'],
    ['09876543210', '9876543210'],
    ['0 98765 43210', '9876543210'],
    ['\u00a09876543210\u00a0', '9876543210'],
    ['9876543210', '9876543210'],
    ['6000000001', '6000000001'],
    ['+91 60000 00001', '6000000001'],
    ['06000000001', '6000000001'],
    ['98765\u00a043210', '9876543210'],
    ['0091 98765 43210', '9876543210'],
    ['00919876543210', '9876543210'],
  ])('%j is saved as %j', (cell, expected) => {
    expect(phone(cell)).toEqual({ phone: expected, issues: [] });
  });

  test('a number cell of 12 digits starting 91, or 11 starting 0, is read the same way', () => {
    expect(phone('919876543241', true)).toEqual({ phone: '9876543241', issues: [] });
    expect(phone('09876543241', true)).toEqual({ phone: '9876543241', issues: [] });
    expect(phone('9876543241', true)).toEqual({ phone: '9876543241', issues: [] });
  });

  test.each([
    ['987654321', 'PHONE_TOO_SHORT'],
    ['12345', 'PHONE_TOO_SHORT'],
    ['+91', 'PHONE_TOO_SHORT'],
    ['98765432101', 'PHONE_TOO_LONG'],
    ['9198765432101', 'PHONE_TOO_LONG'],
    ['+44 7911 123456', 'PHONE_TOO_LONG'],
    ['91987654321', 'PHONE_TOO_LONG'],
    ['098765432101', 'PHONE_TOO_LONG'],
    ['915876543210', 'PHONE_BAD_START'],
    ['+9876543210', 'PHONE_TOO_SHORT'],
    ['+98 765 432 10', 'PHONE_TOO_SHORT'],
    ['+09876543210', 'PHONE_TOO_LONG'],
    ['+0091 98765 43210', 'PHONE_TOO_LONG'],
    ['5876543210', 'PHONE_BAD_START'],
    ['+91 5876543210', 'PHONE_BAD_START'],
    ['05876543210', 'PHONE_BAD_START'],
    ['abc9876543210', 'PHONE_NOT_DIGITS'],
    ['98765 4321O', 'PHONE_NOT_DIGITS'],
    ['9876543210 / 9876543211', 'PHONE_NOT_DIGITS'],
    ['98765+43210', 'PHONE_NOT_DIGITS'],
  ])('%j is refused on its row as %s, and is not sent', (cell, code) => {
    expect(phone(cell)).toEqual({ phone: '', issues: [code] });
  });

  test('a rounded number is still its own refusal, ahead of the shape check', () => {
    expect(phone('9.87654E+09')).toEqual({ phone: '', issues: ['PHONE_STORED_AS_NUMBER'] });
  });

  test.each(['9876543210.0', '987654321.0', '9876543210.50'])(
    'a decimal such as %j is a number written with decimals, not a phone with a dot in it',
    (cell) => {
      expect(phone(cell)).toEqual({ phone: '', issues: ['PHONE_STORED_AS_NUMBER'] });
    },
  );

  test('an empty phone stays empty and is not an error', () => {
    expect(phone('')).toEqual({ phone: '', issues: [] });
    expect(phone('   ')).toEqual({ phone: '', issues: [] });
  });
});

describe('the date arithmetic does not depend on the time zone of the phone', () => {
  // A test cannot change the zone of the process (jest gives each test file a copy of process.env), so the guard is
  // that the conversion never asks a Date for local time: the local getters throw while it runs.
  const localGetters = [
    'getFullYear',
    'getMonth',
    'getDate',
    'getDay',
    'getHours',
    'getTimezoneOffset',
  ] as const;

  test('serials are read with UTC getters only, so every zone gives the same day', () => {
    const spies = localGetters.map((name) =>
      jest.spyOn(Date.prototype, name).mockImplementation(() => {
        throw new Error(`${name} reads local time`);
      }),
    );
    try {
      expect(excelSerialToIso(46023)).toBe('2026-01-01');
      expect(excelSerialToIso(46023 - 1462, true)).toBe('2026-01-01');
      expect(excelSerialToIso(59)).toBe('1900-02-28');
      expect(excelSerialToIso(61)).toBe('1900-03-01');
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe('the 1950 to 2100 window holds in the 1904 system too', () => {
  const dates = (serial: string, date1904: boolean) => {
    const result = rowsFromTable(
      [header('name', 'joined_on'), { row: 2, cells: ['Asha', serial], numeric: [1], dated: [1] }],
      { date1904 },
    );
    if (!result.ok) throw new Error('refused');
    return result.rows[0]?.joined_on;
  };

  const serial1904 = (year: number, month: number, day: number) =>
    String(Date.UTC(year, month - 1, day) / 86_400_000 + 25569 - 1462);

  test('1904 serials for 1950-01-01 and 2100-12-31 are read, one day outside either end is left as written', () => {
    expect(dates(serial1904(1950, 1, 1), true)).toBe('1950-01-01');
    expect(dates(serial1904(2100, 12, 31), true)).toBe('2100-12-31');
    expect(dates(serial1904(1949, 12, 31), true)).toBe(serial1904(1949, 12, 31));
    expect(dates(serial1904(2101, 1, 1), true)).toBe(serial1904(2101, 1, 1));
  });

  test('a fractional serial at the 1900 quirk is floored: 59.5 is 28 Feb, 60.5 is not a day', () => {
    expect(excelSerialToIso(59.5)).toBe('1900-02-28');
    expect(excelSerialToIso(60.5)).toBeNull();
  });
});
