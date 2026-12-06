import { GYM_IMPORT_BYTES_MAX, GYM_IMPORT_CELL_MAX, GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readImportBytes } from '../read-import-file';
import {
  DATE_STYLE,
  HEADER,
  PNG_BYTES,
  XLS_BYTES,
  buildXlsx,
  randomBytes,
  sheetXml,
  textRows,
  utf16,
  utf8,
  utf8Bom,
  windows1252,
  withPrefix,
} from './fixtures';

const DOCS = join(__dirname, '../../../../../../..', 'docs/evidence/G17.app');
const CSV = `${HEADER}\nE1,Asha Rao,9876500001,,adult,2026-01-01,,,,,\nE2,आशा राव,9876500002,,adult,2026-01-02,,,,,`;

const rows = (result: ReturnType<typeof readImportBytes>) => {
  if (!result.ok) throw new Error(`refused: ${result.problem}`);
  return result.rows;
};

describe('readImportBytes: files it reads', () => {
  test('UTF-8 CSV, with and without a mark, CRLF, with Devanagari intact', () => {
    expect(rows(readImportBytes(utf8(CSV), 'members.csv'))).toHaveLength(2);
    expect(rows(readImportBytes(utf8Bom(CSV.replace(/\n/g, '\r\n')), 'members.csv'))[1]?.name).toBe(
      'आशा राव',
    );
  });

  test('UTF-16 (Excel’s “Unicode Text”), whichever byte order', () => {
    for (const order of ['le', 'be'] as const) {
      expect(rows(readImportBytes(utf16(CSV, order, true), 'members.txt'))[1]?.name).toBe(
        'आशा राव',
      );
    }
  });

  test('a Windows-1252 file keeps its accents', () => {
    const bytes = windows1252('name,phone\nRené Müller,9876500001\nZoë – “Z”,9876500002');
    expect(rows(readImportBytes(bytes, 'old-excel.csv')).map((r) => r.name)).toEqual([
      'René Müller',
      'Zoë – “Z”',
    ]);
  });

  test('a semicolon file and a tab file', () => {
    expect(rows(readImportBytes(utf8('name;phone\nAsha;9876500001'), 'eu.csv'))[0]).toEqual({
      row: 2,
      name: 'Asha',
      phone: '9876500001',
    });
    expect(
      rows(readImportBytes(utf8('name\tphone\nAsha\t9876500001'), 'sheet.tsv'))[0]?.phone,
    ).toBe('9876500001');
  });

  test('an .xlsx, even one named .csv, is read as the spreadsheet it is', () => {
    const xlsx = buildXlsx({
      sheets: [
        sheetXml(
          textRows([
            ['name', 'phone'],
            ['Asha', '9876500001'],
          ]),
        ),
      ],
    });
    expect(rows(readImportBytes(xlsx, 'members.xlsx'))[0]?.name).toBe('Asha');
    expect(rows(readImportBytes(xlsx, 'members.csv'))[0]?.name).toBe('Asha');
  });

  test('the committed 150-row sample reads the same from CSV and from .xlsx', () => {
    const csv = rows(
      readImportBytes(readFileSync(join(DOCS, 'sample-150-members.csv')), 'sample.csv'),
    );
    const xlsx = rows(
      readImportBytes(readFileSync(join(DOCS, 'sample-150-members.xlsx')), 'sample.xlsx'),
    );
    expect(csv).toHaveLength(150);
    expect(xlsx).toEqual(csv);
  });
});

describe('readImportBytes: files it refuses', () => {
  const refused = (bytes: Uint8Array, name: string) => {
    const result = readImportBytes(bytes, name);
    return result.ok ? 'accepted' : result.problem;
  };

  test('an empty file, or only whitespace', () => {
    expect(refused(new Uint8Array(), 'a.csv')).toBe('empty');
    expect(refused(utf8('\r\n \r\n'), 'a.csv')).toBe('empty');
    expect(refused(utf8(HEADER), 'a.csv')).toBe('empty');
    expect(refused(buildXlsx({ sheets: [sheetXml([])] }), 'a.xlsx')).toBe('empty');
  });

  test('random binary, however it is named', () => {
    expect(refused(randomBytes(4096), 'photo.csv')).toBe('binary');
    expect(refused(randomBytes(4096), 'members')).toBe('binary');
  });

  test('a picture, a PDF or an old Excel file, even when named .csv', () => {
    expect(refused(PNG_BYTES, 'members.csv')).toBe('unsupportedType');
    expect(refused(utf8('%PDF-1.4 ...'), 'members.csv')).toBe('unsupportedType');
    expect(refused(XLS_BYTES, 'members.csv')).toBe('unsupportedType');
  });

  test.each([
    'members.xls',
    'members.xlsm',
    'members.ods',
    'scan.pdf',
    'p.png',
    'p.JPG',
    'm.numbers',
  ])('%s is refused by its type, whatever is inside', (name) => {
    expect(refused(utf8(CSV), name)).toBe('unsupportedType');
  });

  test('a file over 10 MB', () => {
    expect(refused(new Uint8Array(GYM_IMPORT_BYTES_MAX + 1).fill(97), 'big.csv')).toBe('tooLarge');
  });

  test('a spreadsheet over 10 MB is refused for its size before it is opened', () => {
    const zip = new Uint8Array(GYM_IMPORT_BYTES_MAX + 1);
    zip.set([0x50, 0x4b, 0x03, 0x04]);
    expect(refused(zip, 'big.xlsx')).toBe('tooLarge');
  });

  test('a file of exactly 10 MB is not refused for its size', () => {
    const head = utf8('name\n');
    const bytes = new Uint8Array(GYM_IMPORT_BYTES_MAX).fill(97);
    bytes.set(head);
    bytes[GYM_IMPORT_BYTES_MAX - 1] = 0x0a;
    // It has one row, whose single cell is too long, which is a different refusal.
    expect(refused(bytes, 'edge.csv')).toBe('cellTooLong');
  });

  test('a file with no header row', () => {
    expect(refused(utf8('Asha Rao,9876500001\nRavi,9876500002'), 'a.csv')).toBe('noNameColumn');
    expect(refused(utf8('phone,email\n1,2'), 'a.csv')).toBe('noNameColumn');
  });

  test('a quote that never closes', () => {
    expect(refused(utf8('name\n"Asha Rao\nRavi'), 'a.csv')).toBe('badQuote');
  });

  test('too many rows, a cell too long, a row wider than the header', () => {
    const many = Array.from({ length: GYM_IMPORT_ROW_MAX + 1 }, (_, i) => `M${i}`).join('\n');
    expect(refused(utf8(`name\n${many}`), 'a.csv')).toBe('tooManyRows');
    expect(refused(utf8(`name\n${'x'.repeat(GYM_IMPORT_CELL_MAX + 1)}`), 'a.csv')).toBe(
      'cellTooLong',
    );
    expect(refused(utf8('name\nAsha,extra'), 'a.csv')).toBe('ragged');
  });

  test('a broken or hostile .xlsx', () => {
    expect(refused(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 9, 9, 9]), 'a.xlsx')).toBe(
      'unreadable',
    );
    const doctype = '<!DOCTYPE x [<!ENTITY a "b">]>';
    const hostile = sheetXml(textRows([['name'], ['x']])).replace(
      '<worksheet',
      `${doctype}<worksheet`,
    );
    expect(refused(buildXlsx({ sheets: [hostile] }), 'a.xlsx')).toBe('unsafeFile');
  });

  test('an .xlsx whose rows run past the limit', () => {
    const table = [
      ['name'],
      ...Array.from({ length: GYM_IMPORT_ROW_MAX + 1 }, (_, i) => [`M${i}`]),
    ];
    expect(refused(buildXlsx({ sheets: [sheetXml(textRows(table))] }), 'a.xlsx')).toBe(
      'tooManyRows',
    );
  });
});

describe('readImportBytes: numeric phones in a spreadsheet', () => {
  test('a phone Excel rounded is flagged on its row; the digits that survived are kept, a leading 0 is dropped', () => {
    const sheet = sheetXml([
      { r: 1, cells: [{ i: 'name' }, { i: 'phone' }] },
      { r: 2, cells: [{ i: 'Asha' }, { n: '9.87654E+09' }] },
      { r: 3, cells: [{ i: 'Ravi' }, { n: '9876543211' }] },
      { r: 4, cells: [{ i: 'Meena' }, { i: '09876543212' }] },
    ]);
    const result = readImportBytes(buildXlsx({ sheets: [sheet] }), 'a.xlsx');
    if (!result.ok) throw new Error('expected rows');
    expect(result.issues).toEqual([{ row: 2, code: 'PHONE_STORED_AS_NUMBER' }]);
    expect(result.rows.map((r) => r.phone)).toEqual(['', '9876543211', '9876543212']);
  });
});

describe('readImportBytes: files an owner really has', () => {
  const rows = (result: ReturnType<typeof readImportBytes>) => {
    if (!result.ok) throw new Error(`refused: ${result.problem}`);
    return result;
  };

  test('a CRLF CSV with Devanagari names and spaced +91 phones imports with the phones reshaped', () => {
    const csv = [
      'name,phone,joined_on,age_status',
      'आशा राव,+91 98765 43210,2026-01-01,adult',
      'रवि कुमार,98765 43211,2026-01-02,adult',
      'मीना,919876543212,2026-01-03,adult',
      'सीमा,09876543213,2026-01-04,adult',
    ].join('\r\n');
    const result = rows(readImportBytes(utf8(csv), 'members.csv'));
    expect(result.issues).toEqual([]);
    expect(result.rows.map((r) => [r.name, r.phone])).toEqual([
      ['आशा राव', '9876543210'],
      ['रवि कुमार', '9876543211'],
      ['मीना', '9876543212'],
      ['सीमा', '9876543213'],
    ]);
  });

  const datedSheet = (properties: string) =>
    buildXlsx({
      workbookProperties: properties,
      sheets: [
        sheetXml([
          {
            r: 1,
            cells: [
              { i: 'name' },
              { i: 'joined_on' },
              { i: 'plan_code' },
              { i: 'starts_on' },
              { i: 'ends_on' },
            ],
          },
          {
            r: 2,
            cells: [
              { i: 'Asha' },
              { n: '46023', style: DATE_STYLE },
              { i: 'MON' },
              { n: '46023', style: DATE_STYLE },
              { n: '46054', style: DATE_STYLE },
            ],
          },
        ]),
      ],
    });

  test('a workbook in the 1904 system gives the day the owner sees, not one 1,462 days later', () => {
    // 46023 is 2026-01-01 in the 1900 system, and 2030-01-02 if it is wrongly read in the 1904 system.
    const in1900 = rows(readImportBytes(datedSheet(''), 'a.xlsx'));
    expect(in1900.rows[0]).toMatchObject({
      joined_on: '2026-01-01',
      starts_on: '2026-01-01',
      ends_on: '2026-02-01',
    });
    // The same day in a 1904 workbook is stored as 44561 (and 44592 for 2026-02-01).
    const sheet1904 = buildXlsx({
      workbookProperties: '<workbookPr date1904="1"/>',
      sheets: [
        sheetXml([
          {
            r: 1,
            cells: [
              { i: 'name' },
              { i: 'joined_on' },
              { i: 'plan_code' },
              { i: 'starts_on' },
              { i: 'ends_on' },
            ],
          },
          {
            r: 2,
            cells: [
              { i: 'Asha' },
              { n: '44561', style: DATE_STYLE },
              { i: 'MON' },
              { n: '44561', style: DATE_STYLE },
              { n: '44592', style: DATE_STYLE },
            ],
          },
        ]),
      ],
    });
    const in1904 = rows(readImportBytes(sheet1904, 'b.xlsx'));
    expect(in1904.rows[0]).toMatchObject({
      joined_on: '2026-01-01',
      starts_on: '2026-01-01',
      ends_on: '2026-02-01',
    });
    // And the 1900-system serial read in a 1904 workbook is what it really is there: four years on, not hidden.
    const misread = rows(readImportBytes(datedSheet('<workbookPr date1904="1"/>'), 'c.xlsx'));
    expect(misread.rows[0]?.joined_on).toBe('2030-01-02');
  });

  test('an .xlsx whose XML carries a namespace prefix is read, not called empty', () => {
    const xlsx = buildXlsx({
      sheets: [
        withPrefix(
          sheetXml(
            textRows([
              ['name', 'phone'],
              ['Asha Rao', '98765 43210'],
            ]),
          ),
        ),
      ],
    });
    const result = rows(readImportBytes(xlsx, 'sdk.xlsx'));
    expect(result.rows).toEqual([{ row: 2, name: 'Asha Rao', phone: '9876543210' }]);
  });
});
