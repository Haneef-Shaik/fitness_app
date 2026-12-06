import { GYM_IMPORT_CELL_MAX, GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv, rowsFromCsv, sniffDelimiter } from '../csv';

const HEADER =
  'external_member_id,name,phone,email,age_status,joined_on,plan_code,starts_on,ends_on,opening_due,tags';

describe('parseCsv', () => {
  test('splits fields and records, in CRLF or LF files, with or without a final newline', () => {
    expect(parseCsv('a,b\r\nc,d\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseCsv('a,b\nc,d')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  test('reads quoted fields: commas, doubled quotes and line breaks inside quotes', () => {
    expect(parseCsv('"Rao, Asha","say ""hi""","two\nlines"')).toEqual([
      ['Rao, Asha', 'say "hi"', 'two\nlines'],
    ]);
  });

  test('drops a byte order mark and keeps empty fields', () => {
    expect(parseCsv('﻿a,,c')).toEqual([['a', '', 'c']]);
  });

  test('keeps Devanagari names intact', () => {
    expect(parseCsv('आशा राव,9876543210')).toEqual([['आशा राव', '9876543210']]);
  });

  test('an unterminated quote is a problem, not a silent merge of the rest of the file', () => {
    expect(() => parseCsv('a,"b\nc,d')).toThrow(/quote/i);
  });
});

describe('rowsFromCsv', () => {
  test('numbers rows like a spreadsheet (header is row 1) and keeps blank lines in the count', () => {
    const result = rowsFromCsv(
      `${HEADER}\nE1,Asha,+919876500001,,adult,2026-01-01,,,,,\n\nE2,Ravi,+919876500002,,adult,2026-01-01,,,,,`,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows.map((r) => r.row)).toEqual([2, 4]);
    expect(result.rows[0]).toMatchObject({
      external_member_id: 'E1',
      name: 'Asha',
      phone: '+919876500001',
    });
  });

  test('finds columns by header name in any order, ignoring case and spaces, and reports unknown ones', () => {
    const result = rowsFromCsv('Name, Phone ,Favourite colour\nAsha,9876500001,blue');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]).toEqual({ row: 2, name: 'Asha', phone: '9876500001' });
    expect(result.ignoredColumns).toEqual(['Favourite colour']);
  });

  test('a file without a name column is refused', () => {
    expect(rowsFromCsv('phone,email\n1,2')).toEqual({ ok: false, problem: 'noNameColumn' });
  });

  test('an empty file, or a header with no rows, is refused', () => {
    expect(rowsFromCsv('')).toEqual({ ok: false, problem: 'empty' });
    expect(rowsFromCsv('   \n  ')).toEqual({ ok: false, problem: 'empty' });
    expect(rowsFromCsv(HEADER)).toEqual({ ok: false, problem: 'empty' });
  });

  test('accepts exactly 2,000 rows and refuses 2,001', () => {
    const body = (n: number) =>
      Array.from({ length: n }, (_, i) => `E${i},Member ${i},,,adult,,,,,,`).join('\n');
    const exact = rowsFromCsv(`${HEADER}\n${body(GYM_IMPORT_ROW_MAX)}`);
    expect(exact.ok && exact.rows.length).toBe(GYM_IMPORT_ROW_MAX);
    expect(rowsFromCsv(`${HEADER}\n${body(GYM_IMPORT_ROW_MAX + 1)}`)).toEqual({
      ok: false,
      problem: 'tooManyRows',
    });
  });

  test('refuses a cell over 500 characters, naming the row', () => {
    const long = 'x'.repeat(GYM_IMPORT_CELL_MAX + 1);
    expect(rowsFromCsv(`name\nAsha\n${long}`)).toEqual({
      ok: false,
      problem: 'cellTooLong',
      row: 3,
    });
    expect(rowsFromCsv(`name\n${'x'.repeat(GYM_IMPORT_CELL_MAX)}`).ok).toBe(true);
  });

  test('refuses a file over 10 MB before reading it', () => {
    expect(rowsFromCsv('name\n' + 'a'.repeat(10_000_001))).toEqual({
      ok: false,
      problem: 'tooLarge',
    });
  });

  test('a row with more cells than the header is refused, not truncated', () => {
    expect(rowsFromCsv('name,phone\nAsha,1,extra')).toEqual({
      ok: false,
      problem: 'ragged',
      row: 2,
    });
  });

  test('a malformed quote is reported as a problem', () => {
    expect(rowsFromCsv('name\n"Asha')).toEqual({ ok: false, problem: 'badQuote' });
  });

  test('a duplicated header column is refused', () => {
    expect(rowsFromCsv('name,name\nA,B')).toEqual({ ok: false, problem: 'duplicateColumn' });
  });
});

describe('sniffDelimiter and delimited files', () => {
  test.each([
    ['name,phone,email\nAsha,1,a@x.in', ','],
    ['name;phone;email\nAsha;1;a@x.in', ';'],
    ['name\tphone\temail\nAsha\t1\ta@x.in', '\t'],
    ['name\nAsha', ','],
    ['"name, full";phone\nAsha;1', ';'],
    ['﻿name;phone\nAsha;1', ';'],
    ['name;phone\r\nAsha;1,5', ';'],
  ])('%j is %j', (text, delimiter) => {
    expect(sniffDelimiter(text)).toBe(delimiter);
  });

  test('the header line decides, so commas inside the data of a semicolon file stay in their cells', () => {
    const result = rowsFromCsv(
      'name;phone;tags\nAsha Rao;9876543210;"a, b"\nRavi, Jr;9876543211;x',
    );
    expect(result.ok && result.rows).toEqual([
      { row: 2, name: 'Asha Rao', phone: '9876543210', tags: 'a, b' },
      { row: 3, name: 'Ravi, Jr', phone: '9876543211', tags: 'x' },
    ]);
  });

  test('a tab-separated file works, with CRLF endings, quoted line breaks and blank lines at the end', () => {
    const text = 'name\tphone\r\n"Asha\nRao"\t9876543210\r\nRavi\t9876543211\r\n\r\n\r\n';
    const result = rowsFromCsv(text);
    expect(result.ok && result.rows).toEqual([
      { row: 2, name: 'Asha\nRao', phone: '9876543210' },
      { row: 3, name: 'Ravi', phone: '9876543211' },
    ]);
  });

  test('a phone saved as 9.87654E+09 by a spreadsheet is flagged, not imported', () => {
    const result = rowsFromCsv('name,phone\nAsha,9.87654E+09\nRavi,9876543211');
    if (!result.ok) throw new Error('expected rows');
    expect(result.issues).toEqual([{ row: 2, code: 'PHONE_STORED_AS_NUMBER' }]);
    expect(result.rows.map((r) => r.phone)).toEqual(['', '9876543211']);
  });

  test('a file whose first row is data, not a header, is refused', () => {
    expect(rowsFromCsv('Asha Rao,9876543210\nRavi,9876543211')).toEqual({
      ok: false,
      problem: 'noNameColumn',
    });
  });
});

describe('the timed-setup sample file (docs/evidence/G17.app)', () => {
  const file = join(
    __dirname,
    '../../../../../../..',
    'docs/evidence/G17.app/sample-150-members.csv',
  );

  test('reads as exactly 150 importable rows with the template columns and no ignored column', () => {
    const result = rowsFromCsv(readFileSync(file, 'utf8'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(150);
    expect(result.ignoredColumns).toEqual([]);
    expect(new Set(result.rows.map((r) => r.phone)).size).toBe(150);
    expect(result.rows.every((r) => /^[6-9]\d{9}$/.test(r.phone ?? ''))).toBe(true);
  });
});
