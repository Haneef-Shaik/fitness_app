import { readXlsx } from '../xlsx';
import { rowsFromTable } from '../table';
import {
  buildXlsx,
  corruptEntryData,
  randomBytes,
  sheetXml,
  stylesXml,
  withPrefix,
  type XlsxRow,
  type XlsxSpec,
} from './fixtures';

/**
 * A number in a date column is a date only when its cell is formatted as one. A cell with no date format holding 25000 is
 * an amount or an id, and reading it as 1968-06-11 would save a membership the owner never sees (attempt 4 did).
 * These tests go from the bytes of an .xlsx to the rows that are sent.
 */

const SERIAL = '46027'; // 2026-01-05 in the 1900 system, 2030-01-06 in the 1904 system

/** The joined_on and starts_on that would be sent for one member whose two date cells use cellXfs index `style`. */
function sent(value: string, style: number | undefined, spec: Omit<XlsxSpec, 'sheets'> = {}) {
  const rows: XlsxRow[] = [
    { r: 1, cells: [{ i: 'name' }, { i: 'joined_on' }, { i: 'plan_code' }, { i: 'starts_on' }] },
    {
      r: 2,
      cells: [{ i: 'Asha' }, { n: value, style }, { i: 'MON' }, { n: value, style }],
    },
  ];
  const read = readXlsx(buildXlsx({ sheets: [sheetXml(rows)], ...spec }));
  if (!read.ok) return { refused: read.problem } as const;
  const result = rowsFromTable(read.table, { date1904: read.date1904 });
  if (!result.ok) throw new Error(`table refused: ${result.problem}`);
  return { joined: result.rows[0]?.joined_on, starts: result.rows[0]?.starts_on } as const;
}

const date = (iso: string) => ({ joined: iso, starts: iso });
const left = (value: string) => ({ joined: value, starts: value });

describe('a plain number in a date column is never read as a date', () => {
  test('General-formatted 25000 in joined_on and starts_on is sent as written, so the server flags it', () => {
    expect(sent('25000', undefined)).toEqual(left('25000'));
    expect(sent('25000', 0)).toEqual(left('25000'));
  });

  test('the same in a 1904 workbook', () => {
    expect(sent('25000', undefined, { workbookProperties: '<workbookPr date1904="1"/>' })).toEqual(
      left('25000'),
    );
  });

  test('a date-formatted serial is converted, in a 1900 file and in a 1904 file', () => {
    expect(sent(SERIAL, 1)).toEqual(date('2026-01-05'));
    expect(sent(SERIAL, 1, { workbookProperties: '<workbookPr date1904="1"/>' })).toEqual(
      date('2030-01-06'),
    );
  });

  test('the 1950 to 2100 window still holds for a date-formatted number', () => {
    expect(sent('5', 1)).toEqual(left('5'));
    expect(sent('99999', 1)).toEqual(left('99999'));
  });
});

describe('built-in number format ids', () => {
  // 14 to 17 are dates, 22 is date and time, 27 to 36 and 50 to 58 are the East Asian date formats.
  const DATE_IDS = [
    ...Array.from({ length: 4 }, (_, i) => 14 + i), // 14 to 17
    22,
    ...Array.from({ length: 10 }, (_, i) => 27 + i), // 27 to 36
    ...Array.from({ length: 9 }, (_, i) => 50 + i), // 50 to 58
  ];
  // 18 h:mm AM/PM, 19 h:mm:ss AM/PM, 20 h:mm, 21 h:mm:ss, 45 mm:ss, 46 [h]:mm:ss, 47 mmss.0: times, not dates.
  const TIME_IDS = [18, 19, 20, 21, 45, 46, 47];
  const OTHER_IDS = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 23, 24, 25, 26, 37, 38, 39, 40, 41, 42, 43, 44,
    48, 49, 59, 100,
  ];

  test.each(DATE_IDS)('id %i is a date format', (id) => {
    expect(sent(SERIAL, 1, { stylesXml: stylesXml([0, id]) })).toEqual(date('2026-01-05'));
  });

  test.each(TIME_IDS)(
    'id %i is a time of day or an elapsed time: the number is sent as written',
    (id) => {
      expect(sent(SERIAL, 1, { stylesXml: stylesXml([0, id]) })).toEqual(left(SERIAL));
      expect(sent('25000', 1, { stylesXml: stylesXml([0, id]) })).toEqual(left('25000'));
    },
  );

  test.each(OTHER_IDS)('id %i is not a date format', (id) => {
    expect(sent(SERIAL, 1, { stylesXml: stylesXml([0, id]) })).toEqual(left(SERIAL));
  });
});

describe('custom number formats', () => {
  const run = (code: string) => sent(SERIAL, 1, { stylesXml: stylesXml([0, 164], { 164: code }) });

  test.each([
    'dd/mm/yyyy',
    '[$-409]d-mmm-yy',
    'yyyy\\-mm\\-dd',
    'yyyy-mm-dd',
    'mmmm yyyy',
    'd-mmm',
    'mmmm',
    'mmm-yy',
    '[$-F800]dddd, mmmm dd, yyyy',
    'm/d/yy h:mm',
    'DD/MM/YYYY',
    '[Red]dd/mm/yyyy',
    '"Joined" dd/mm/yyyy',
    'yyyy-mm-dd hh:mm',
  ])('%j is a date format', (code) => {
    expect(run(code)).toEqual(date('2026-01-05'));
  });

  test.each([
    '"day "0',
    '0.00',
    '#,##0',
    'General',
    '[Red]0.00',
    '0.0\\d',
    '#,##0 "months"',
    '0.00E+00',
    '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)',
    '[h]:mm:ss',
    '[m]:ss',
    'h:mm:ss AM/PM',
    'hh:mm:ss AM/PM',
    'h:mm',
    'mm:ss',
    '0.00_y',
    '0*m',
    '#,##0_d',
    'AM/PM',
    '[hh]:mm:ss yyyy',
    '"year"@',
    '',
  ])('%j is not a date format', (code) => {
    expect(run(code)).toEqual(left(SERIAL));
  });

  test('the file defines a format for an id: its definition is what counts, built-in or not', () => {
    // 14 is a date format unless the file says otherwise; 9 is not unless the file says so.
    expect(sent(SERIAL, 1, { stylesXml: stylesXml([0, 14], { 14: '0.00' }) })).toEqual(
      left(SERIAL),
    );
    expect(sent(SERIAL, 1, { stylesXml: stylesXml([0, 9], { 9: 'dd/mm/yyyy' }) })).toEqual(
      date('2026-01-05'),
    );
  });

  test('a format defined twice is a damaged file and is not a date', () => {
    const twice = (first: string, second: string) =>
      stylesXml([0, 164]).replace(
        '<fonts',
        `<numFmts count="2"><numFmt numFmtId="164" formatCode="${first}"/><numFmt numFmtId="164" formatCode="${second}"/></numFmts><fonts`,
      );
    expect(sent(SERIAL, 1, { stylesXml: twice('dd/mm/yyyy', '0.00') })).toEqual(left(SERIAL));
    expect(sent(SERIAL, 1, { stylesXml: twice('0.00', 'dd/mm/yyyy') })).toEqual(left(SERIAL));
    expect(sent(SERIAL, 1, { stylesXml: twice('dd/mm/yyyy', 'dd/mm/yyyy') })).toEqual(left(SERIAL));
  });

  test('a number format id that is not written as a whole number is not a date (0x0E, 14.0, +14, a space)', () => {
    for (const id of ['0x0E', '14.0', '+14', ' 14', '1.4e1', '']) {
      const raw = stylesXml([0, 14]).replace(
        'numFmtId="14" applyNumberFormat',
        `numFmtId="${id}" applyNumberFormat`,
      );
      expect(raw).toContain(`numFmtId="${id}"`);
      expect(sent(SERIAL, 1, { stylesXml: raw })).toEqual(left(SERIAL));
    }
  });

  test('a custom id with no definition (beyond the formats the file lists) is not a date', () => {
    expect(sent(SERIAL, 1, { stylesXml: stylesXml([0, 165], { 164: 'dd/mm/yyyy' }) })).toEqual(
      left(SERIAL),
    );
  });
});

describe('a style that cannot be trusted fails safe: the number is sent as written, never converted', () => {
  test('no styles part at all', () => {
    expect(sent(SERIAL, 1, { stylesXml: null })).toEqual(left(SERIAL));
    expect(sent(SERIAL, undefined, { stylesXml: null })).toEqual(left(SERIAL));
  });

  test('a styles part that is not XML (the file still opens)', () => {
    expect(sent(SERIAL, 1, { stylesXml: '<styleSheet><cellXfs><xf numFmtId="14"' })).toEqual(
      left(SERIAL),
    );
    expect(sent(SERIAL, 1, { stylesXml: 'not xml at all' })).toEqual(left(SERIAL));
  });

  test('a styles part over its size cap is not read (the file still opens)', () => {
    const padding = `<!--${Buffer.from(randomBytes(500_000)).toString('base64')}-->`;
    const big = stylesXml([0, 14]).replace('<fonts', `${padding}<fonts`);
    expect(big.length).toBeGreaterThan(512 * 1024);
    expect(sent(SERIAL, 1, { stylesXml: big })).toEqual(left(SERIAL));
    // The same part under the cap works, so it was the size that stopped it.
    const small = stylesXml([0, 14]).replace('<fonts', '<!--ok--><fonts');
    expect(sent(SERIAL, 1, { stylesXml: small })).toEqual(date('2026-01-05'));
  });

  test('the styles cap is exact: a part of 512 KB is read, one byte more is not', () => {
    const CAP = 512 * 1024;
    const base = stylesXml([0, 14]);
    const sized = (bytes: number) => {
      const filler = bytes - Buffer.byteLength(base) - '<!---->'.length;
      // Noise, not repeated text: a part this large that compressed 200 times would be refused for its ratio.
      const noise = Buffer.from(randomBytes(filler)).toString('base64').slice(0, filler);
      return base.replace('<fonts', `<!--${noise}--><fonts`);
    };
    expect(Buffer.byteLength(sized(CAP))).toBe(CAP);
    expect(sent(SERIAL, 1, { stylesXml: sized(CAP) })).toEqual(date('2026-01-05'));
    expect(sent(SERIAL, 1, { stylesXml: sized(CAP + 1) })).toEqual(left(SERIAL));
  });

  test('a cell whose style points past the cellXfs list', () => {
    expect(sent(SERIAL, 2)).toEqual(left(SERIAL));
    expect(sent(SERIAL, 99)).toEqual(left(SERIAL));
  });

  test('a style attribute that is not a whole number', () => {
    const rows = (s: string) =>
      `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is></c><c r="B1" t="inlineStr"><is><t>joined_on</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Asha</t></is></c><c r="B2" s="${s}"><v>${SERIAL}</v></c></row></sheetData></worksheet>`;
    for (const bad of ['abc', '-1', '1.5', '', '1e0', ' 1']) {
      // Every style is a date format, so only the attribute itself can keep the number from being read as a date.
      const read = readXlsx(buildXlsx({ sheets: [rows(bad)], stylesXml: stylesXml([14, 14]) }));
      if (!read.ok) throw new Error('refused');
      const result = rowsFromTable(read.table, { date1904: read.date1904 });
      expect(result.ok && result.rows[0]?.joined_on).toBe(SERIAL);
    }
  });

  test('the xf entries under cellStyleXfs are not cell styles (only cellXfs is counted)', () => {
    // The default styles part has three decoy xf entries with format 14 under cellStyleXfs, before cellXfs [General, 14].
    expect(sent(SERIAL, 0)).toEqual(left(SERIAL));
    expect(sent(SERIAL, 1)).toEqual(date('2026-01-05'));
    expect(sent(SERIAL, 2)).toEqual(left(SERIAL));
  });

  test('a number format listed outside the styles root element is not a format', () => {
    // Before cellXfs, so that a reader that took it for a format would let style 1 be a date.
    const stray = stylesXml([0, 164]).replace(
      '<fonts',
      '<extLst><ext uri="x"><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts></ext></extLst><fonts',
    );
    expect(sent(SERIAL, 1, { stylesXml: stray })).toEqual(left(SERIAL));
    // A format element directly under some other element (not numFmts) is not a format either.
    const wrongParent = stylesXml([0, 164]).replace(
      '<fonts count="1"><font/>',
      '<fonts count="1"><font/><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/>',
    );
    expect(wrongParent).toContain('<font/><numFmt');
    expect(sent(SERIAL, 1, { stylesXml: wrongParent })).toEqual(left(SERIAL));
    const wrongRoot = stylesXml([0, 14]).replace(/styleSheet/g, 'other');
    expect(sent(SERIAL, 1, { stylesXml: wrongRoot })).toEqual(left(SERIAL));
  });

  test('a cell style that is a date format is looked up by the cell, not remembered from the row before', () => {
    const rows: XlsxRow[] = [
      { r: 1, cells: [{ i: 'name' }, { i: 'joined_on' }, { i: 'starts_on' }] },
      { r: 2, cells: [{ i: 'Asha' }, { n: SERIAL, style: 1 }, { n: SERIAL, style: 1 }] },
      { r: 3, cells: [{ i: 'Ravi' }, { n: SERIAL }, { i: '2026-01-05' }] },
      { r: 4, cells: [{ i: 'Meena' }, { n: SERIAL, style: 1 }, { n: SERIAL }] },
    ];
    const read = readXlsx(buildXlsx({ sheets: [sheetXml(rows)] }));
    if (!read.ok) throw new Error('refused');
    const result = rowsFromTable(read.table);
    expect(result.ok && result.rows.map((r) => [r.joined_on, r.starts_on])).toEqual([
      ['2026-01-05', '2026-01-05'],
      [SERIAL, '2026-01-05'],
      ['2026-01-05', SERIAL],
    ]);
  });

  test('a cell with no style attribute has the first style, whatever the file makes of it', () => {
    // Almost always General. A file whose first style is a date format shows such a cell as a date, so it is read as one.
    expect(sent(SERIAL, undefined, { stylesXml: stylesXml([14]) })).toEqual(date('2026-01-05'));
    expect(sent(SERIAL, undefined, { stylesXml: stylesXml([0, 14]) })).toEqual(left(SERIAL));
  });

  test('a DOCTYPE in the styles part is refused like one anywhere else', () => {
    const hostile = stylesXml([0, 14]).replace(
      '<styleSheet',
      '<!DOCTYPE x [<!ENTITY a "b">]><styleSheet',
    );
    expect(sent(SERIAL, 1, { stylesXml: hostile })).toEqual({ refused: 'unsafeFile' });
  });
});

describe('styles written with a namespace prefix', () => {
  test('are read like any other', () => {
    const prefixed = withPrefix(stylesXml([0, 14, 164], { 164: 'dd/mm/yyyy' }));
    expect(sent(SERIAL, 1, { stylesXml: prefixed })).toEqual(date('2026-01-05'));
    expect(sent(SERIAL, 2, { stylesXml: prefixed })).toEqual(date('2026-01-05'));
    expect(sent(SERIAL, 0, { stylesXml: prefixed })).toEqual(left(SERIAL));
  });

  test('a number format element in another namespace does not stand in for a cell format', () => {
    // An extension element called numFmts or xf inside extLst must not change what style 1 means.
    const withExtension = stylesXml([0, 2]).replace(
      '</styleSheet>',
      '<extLst><ext uri="x"><x14:xf numFmtId="14"/></ext></extLst></styleSheet>',
    );
    expect(sent(SERIAL, 1, { stylesXml: withExtension })).toEqual(left(SERIAL));
  });
});

describe('odd but possible styles parts (found by the test-first review)', () => {
  test('a number format with no code, or with no id, is not a format and does not stop the file opening', () => {
    const bare = (numFmt: string) =>
      stylesXml([0, 164]).replace('<fonts', `<numFmts count="1">${numFmt}</numFmts><fonts`);
    expect(sent(SERIAL, 1, { stylesXml: bare('<numFmt numFmtId="164"/>') })).toEqual(left(SERIAL));
    expect(sent(SERIAL, 1, { stylesXml: bare('<numFmt formatCode="dd/mm/yyyy"/>') })).toEqual(
      left(SERIAL),
    );
  });

  test('number formats listed after cellXfs are not used (a writer puts them first): fail safe', () => {
    const late = stylesXml([0, 164], { 164: 'dd/mm/yyyy' });
    const [numFmts] = late.match(/<numFmts[\s\S]*?<\/numFmts>/) ?? [''];
    expect(numFmts).not.toBe('');
    const moved = late.replace(numFmts, '').replace('</styleSheet>', `${numFmts}</styleSheet>`);
    expect(sent(SERIAL, 1, { stylesXml: moved })).toEqual(left(SERIAL));
  });

  test('an empty cellXfs, or none at all, leaves every number as written', () => {
    expect(sent(SERIAL, undefined, { stylesXml: stylesXml([]) })).toEqual(left(SERIAL));
    expect(sent(SERIAL, 0, { stylesXml: stylesXml([]) })).toEqual(left(SERIAL));
    expect(
      sent(SERIAL, 1, { stylesXml: '<styleSheet><fonts count="1"><font/></fonts></styleSheet>' }),
    ).toEqual(left(SERIAL));
  });

  test('an xf with children, and applyNumberFormat="0", still count by their number format id', () => {
    const real = stylesXml([0, 14]).replace(
      '<xf numFmtId="14" applyNumberFormat="1"/>',
      '<xf numFmtId="14" applyNumberFormat="0"><alignment horizontal="center"/></xf>',
    );
    expect(real).toContain('<alignment');
    expect(sent(SERIAL, 1, { stylesXml: real })).toEqual(date('2026-01-05'));
  });

  test('a damaged styles entry (bad deflate data) is a damaged file, not a quiet "no dates"', () => {
    const bytes = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ i: 'name' }, { i: 'joined_on' }] },
          { r: 2, cells: [{ i: 'Asha' }, { n: SERIAL, style: 1 }] },
        ]),
      ],
    });
    expect(readXlsx(corruptEntryData(bytes, 'xl/styles.xml'))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });

  test('an explicit t="n" cell counts as a number, and a date-formatted cell holding text is text', () => {
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is></c><c r="B1" t="inlineStr"><is><t>joined_on</t></is></c><c r="C1" t="inlineStr"><is><t>starts_on</t></is></c></row>' +
      `<row r="2"><c r="A2" t="inlineStr"><is><t>Asha</t></is></c><c r="B2" t="n" s="1"><v>${SERIAL}</v></c><c r="C2" t="inlineStr" s="1"><is><t>${SERIAL}</t></is></c></row></sheetData></worksheet>`;
    const read = readXlsx(buildXlsx({ sheets: [sheet] }));
    if (!read.ok) throw new Error('refused');
    expect(read.table[1]?.dated).toEqual([1]);
    const result = rowsFromTable(read.table);
    expect(result.ok && [result.rows[0]?.joined_on, result.rows[0]?.starts_on]).toEqual([
      '2026-01-05',
      SERIAL,
    ]);
  });

  test('a date-formatted number outside the date columns is never touched', () => {
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is></c><c r="B1" t="inlineStr"><is><t>phone</t></is></c><c r="C1" t="inlineStr"><is><t>opening_due</t></is></c></row>' +
      `<row r="2"><c r="A2" t="inlineStr"><is><t>Asha</t></is></c><c r="B2" s="1"><v>${SERIAL}</v></c><c r="C2" s="1"><v>${SERIAL}</v></c></row></sheetData></worksheet>`;
    const read = readXlsx(buildXlsx({ sheets: [sheet] }));
    if (!read.ok) throw new Error('refused');
    const result = rowsFromTable(read.table);
    expect(result.ok && result.rows[0]?.opening_due).toBe(SERIAL);
  });
});
