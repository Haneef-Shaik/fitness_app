import { GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { parseCsvRows, rowsFromCsv } from '../csv';

describe('parseCsvRows: keeps the file’s own row numbers and drops blank rows as it reads', () => {
  test('a blank line or a line of only separators is not kept, and the numbers still count it', () => {
    expect(parseCsvRows('name,phone\n\nAsha,1\n , \nRavi,2\n')).toEqual([
      { row: 1, cells: ['name', 'phone'] },
      { row: 3, cells: ['Asha', '1'] },
      { row: 5, cells: ['Ravi', '2'] },
    ]);
  });

  test('a quoted line break inside a cell is one row, not two (rows are the spreadsheet’s records)', () => {
    expect(parseCsvRows('name\n"two\nlines"\nRavi')).toEqual([
      { row: 1, cells: ['name'] },
      { row: 2, cells: ['two\nlines'] },
      { row: 3, cells: ['Ravi'] },
    ]);
  });

  test('stops collecting after a header and one row more than an import can hold', () => {
    const lines = Array.from({ length: GYM_IMPORT_ROW_MAX + 50 }, (_, i) => `Member ${i}`);
    const rows = parseCsvRows(['name', ...lines].join('\n'));
    expect(rows).toHaveLength(GYM_IMPORT_ROW_MAX + 2);
    expect(rows.at(-1)?.row).toBe(GYM_IMPORT_ROW_MAX + 2);
  });

  test('a million blank lines after the data are not kept (an Excel export pads like this)', () => {
    const padding = ',,,\r\n'.repeat(1_000_000);
    const rows = parseCsvRows(`name,phone\r\nAsha,1\r\n${padding}`);
    expect(rows).toEqual([
      { row: 1, cells: ['name', 'phone'] },
      { row: 2, cells: ['Asha', '1'] },
    ]);
  });

  test('a quote that never closes still throws', () => {
    expect(() => parseCsvRows('name\n"Asha')).toThrow();
  });
});

describe('rowsFromCsv with padding and with too many rows', () => {
  test('a file padded with blank rows reads the real rows, with their own numbers', () => {
    const result = rowsFromCsv(`name\r\nAsha\r\n${',\r\n'.repeat(500_000)}Ravi\r\n`);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.rows.map((r) => r.row)).toEqual([2, 500_003]);
  });

  test('too many rows is still told as too many rows, and an earlier bad row is still named first', () => {
    const many = Array.from({ length: GYM_IMPORT_ROW_MAX + 1 }, (_, i) => `Member ${i}`);
    expect(rowsFromCsv(['name', ...many].join('\n'))).toEqual({
      ok: false,
      problem: 'tooManyRows',
    });
    expect(rowsFromCsv(['name', 'a,b', ...many].join('\n'))).toEqual({
      ok: false,
      problem: 'ragged',
      row: 2,
    });
  });
});
