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
    expect(result.issues.map((i) => i.row)).toEqual([2]);
    expect(result.rows[1]?.phone).toBe('9876543211');
    // The same text in a text cell is the person's own text, left for the server to judge.
    expect(result.rows[2]?.phone).toBe('9876543212.5');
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
      { row: 2, cells: ['Asha', '46023', '46023.5', '46023'], numeric: [1, 2] },
    ]);
    expect(result.ok && result.rows[0]).toEqual({
      row: 2,
      name: 'Asha',
      joined_on: '2026-01-01',
      starts_on: '2026-01-01',
      ends_on: '46023',
    });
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
    [0, null],
    [2958465, '9999-12-31'],
    [2958466, null],
    [-5, null],
  ])('serial %p is %p', (serial, iso) => {
    expect(excelSerialToIso(serial)).toBe(iso);
  });
});
