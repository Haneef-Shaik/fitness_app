import { strToU8, zipSync } from 'fflate';
import { GYM_IMPORT_CELL_MAX, GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { XLSX_ENTRY_MAX, XLSX_LIMITS, XLSX_PART_MAX, XLSX_SMALL_PART_MAX, readXlsx } from '../xlsx';
import { rowsFromTable } from '../table';
import {
  DATE_STYLE,
  buildXlsx,
  corruptEntryData,
  entrySizes,
  forgeCentralSizes,
  forgeSizes,
  randomBytes,
  renameEntry,
  sharedStringsXml,
  sheetXml,
  textRows,
  withPrefix,
  type XlsxRow,
} from './fixtures';

const table = (bytes: Uint8Array) => {
  const result = readXlsx(bytes);
  if (!result.ok) throw new Error(`refused: ${result.problem}`);
  return result.table;
};

describe('readXlsx: reading', () => {
  test('reads inline strings, shared strings, numbers and Devanagari, with the file’s own row numbers', () => {
    const rows: XlsxRow[] = [
      { r: 1, cells: [{ shared: 0 }, { shared: 1 }, { shared: 2 }] },
      { r: 2, cells: [{ shared: 3 }, { n: '9876543210' }, { i: 'a&b <c>' }] },
      { r: 7, cells: [{ i: 'Ravi' }, null, { s: 'formula text' }] },
    ];
    const bytes = buildXlsx({
      sheets: [sheetXml(rows)],
      shared: ['name', 'phone', 'email', 'आशा राव'],
    });
    expect(table(bytes)).toEqual([
      { row: 1, cells: ['name', 'phone', 'email'], numeric: [] },
      { row: 2, cells: ['आशा राव', '9876543210', 'a&b <c>'], numeric: [1] },
      { row: 7, cells: ['Ravi', '', 'formula text'], numeric: [] },
    ]);
  });

  test('reads shared strings with rich-text runs and skips phonetic text, and decodes character references', () => {
    const sst =
      '<sst><si><r><t>Asha </t></r><r><rPr/><t>Rao</t></r><rPh><t>PHONETIC</t></rPh></si><si><t>x&#x939;y&#1001;&quot;</t></si></sst>';
    const bytes = buildXlsx({
      sheets: [sheetXml([{ r: 1, cells: [{ shared: 0 }, { shared: 1 }] }])],
      extra: { 'xl/sharedStrings.xml': strToU8(sst) },
    });
    expect(table(bytes)[0]?.cells).toEqual(['Asha Rao', 'xहyϩ"']);
  });

  test('reads only the first sheet, in workbook order (not by file name)', () => {
    const first = sheetXml(textRows([['name'], ['From the first sheet']]));
    const second = sheetXml(textRows([['name'], ['From the second sheet']]));
    const workbook =
      '<workbook xmlns:r="x"><sheets><sheet name="B" sheetId="2" r:id="rId2"/><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const bytes = buildXlsx({ sheets: [first, second], workbookXml: workbook });
    expect(table(bytes).map((r) => r.cells[0])).toEqual(['name', 'From the second sheet']);
  });

  test('a cell with no reference follows the one before it, and a row with no number follows the row before', () => {
    const xml =
      '<worksheet><sheetData><row><c t="inlineStr"><is><t>name</t></is></c><c t="inlineStr"><is><t>phone</t></is></c></row><row><c t="inlineStr"><is><t>Asha</t></is></c></row></sheetData></worksheet>';
    expect(table(buildXlsx({ sheets: [xml] }))).toEqual([
      { row: 1, cells: ['name', 'phone'], numeric: [] },
      { row: 2, cells: ['Asha'], numeric: [] },
    ]);
  });

  test('a numeric phone arrives as the number it is, ready to be flagged when it was rounded', () => {
    const bytes = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ i: 'name' }, { i: 'phone' }, { i: 'joined_on' }] },
          { r: 2, cells: [{ i: 'Asha' }, { n: '9.87654E+09' }, { n: '46023', style: DATE_STYLE }] },
          { r: 3, cells: [{ i: 'Ravi' }, { n: '9876543211' }, { n: '46024', style: DATE_STYLE }] },
        ]),
      ],
    });
    const result = rowsFromTable(table(bytes));
    if (!result.ok) throw new Error('expected rows');
    expect(result.issues).toEqual([{ row: 2, code: 'PHONE_STORED_AS_NUMBER' }]);
    expect(result.rows).toEqual([
      { row: 2, name: 'Asha', phone: '', joined_on: '2026-01-01' },
      { row: 3, name: 'Ravi', phone: '9876543211', joined_on: '2026-01-02' },
    ]);
  });

  test('a sheet with no cells is empty', () => {
    expect(readXlsx(buildXlsx({ sheets: [sheetXml([])] }))).toEqual({
      ok: false,
      problem: 'empty',
    });
  });

  test('stops reading a sheet that has far more rows than an import can take', () => {
    const rows = Array.from({ length: GYM_IMPORT_ROW_MAX + 1200 }, (_, i) => ({
      r: i + 1,
      cells: [{ i: i === 0 ? 'name' : `M${i}` }],
    }));
    expect(readXlsx(buildXlsx({ sheets: [sheetXml(rows)] }))).toEqual({
      ok: false,
      problem: 'tooManyRows',
    });
  });
});

describe('readXlsx: files that are not a usable .xlsx', () => {
  test('bytes that are not a zip, or a zip cut short, are unreadable', () => {
    expect(readXlsx(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
    const whole = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] });
    expect(readXlsx(whole.slice(0, Math.floor(whole.length / 2)))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });

  test('a zip that is not a spreadsheet (a Word file, an .ods) is the wrong type', () => {
    const docx = zipSync({ 'word/document.xml': strToU8('<w/>') });
    expect(readXlsx(docx)).toEqual({ ok: false, problem: 'unsupportedType' });
    const ods = zipSync({ 'content.xml': strToU8('<c/>'), mimetype: strToU8('x') });
    expect(readXlsx(ods)).toEqual({ ok: false, problem: 'unsupportedType' });
  });

  test('a macro workbook (.xlsm) is the wrong type', () => {
    const bytes = buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      extra: { 'xl/vbaProject.bin': Uint8Array.from([1, 2, 3]) },
    });
    expect(readXlsx(bytes)).toEqual({ ok: false, problem: 'unsupportedType' });
  });

  test('a sheet with broken XML is unreadable, not half imported', () => {
    const broken = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is>';
    expect(readXlsx(buildXlsx({ sheets: [broken] }))).toEqual({ ok: false, problem: 'unreadable' });
  });

  test('a workbook that names a sheet the zip does not hold is unreadable', () => {
    const bytes = buildXlsx({
      sheets: [sheetXml(textRows([['name']]))],
      workbookXml:
        '<workbook xmlns:r="x"><sheets><sheet name="A" sheetId="1" r:id="rId9"/></sheets></workbook>',
    });
    expect(readXlsx(bytes)).toEqual({ ok: false, problem: 'unreadable' });
  });
});

describe('readXlsx: hostile files are refused before they are expanded', () => {
  const doctype =
    '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]>';

  test.each([
    ['the sheet', (x: string) => ({ sheets: [x.replace('<worksheet', `${doctype}<worksheet`)] })],
    [
      'the shared strings',
      (x: string) => ({
        sheets: [x],
        extra: { 'xl/sharedStrings.xml': strToU8(`${doctype}<sst><si><t>&lol2;</t></si></sst>`) },
      }),
    ],
    [
      'the workbook',
      (x: string) => ({
        sheets: [x],
        workbookXml: `${doctype}<workbook xmlns:r="x"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      }),
    ],
  ])('a DOCTYPE or ENTITY declaration in %s is refused', (_where, make) => {
    const xml = sheetXml(textRows([['name'], ['&lol2;']]));
    expect(readXlsx(buildXlsx(make(xml)))).toEqual({ ok: false, problem: 'unsafeFile' });
  });

  test('an entity the file never declared is left as text, never expanded or dropped', () => {
    const xml = sheetXml(textRows([['name'], ['x']])).replace(
      '<t>x</t>',
      '<t>a&lol;b&amp;lol;</t>',
    );
    expect(table(buildXlsx({ sheets: [xml] }))[1]?.cells).toEqual(['a&lol;b&lol;']);
  });

  test(`more than ${XLSX_ENTRY_MAX} entries is refused`, () => {
    const extra = Object.fromEntries(
      Array.from({ length: XLSX_ENTRY_MAX + 1 }, (_, i) => [`xl/media/${i}.bin`, Uint8Array.of(i)]),
    );
    const bytes = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))], extra });
    expect(readXlsx(bytes)).toEqual({ ok: false, problem: 'unsafeFile' });
  });

  test('a part that expands far more than it should (a zip bomb) is refused by its ratio', () => {
    const bomb = new Uint8Array(24 * 1024 * 1024);
    const bytes = buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      extra: { 'xl/media/bomb.bin': bomb },
    });
    expect(bytes.length).toBeLessThan(200_000);
    expect(readXlsx(bytes)).toEqual({ ok: false, problem: 'unsafeFile' });
  });

  test('a single part over the size limit is refused', () => {
    const bytes = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] });
    expect(readXlsx(bytes, { ...XLSX_LIMITS, partBytes: 100 })).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
    expect(readXlsx(bytes).ok).toBe(true);
    expect(XLSX_LIMITS.partBytes).toBe(XLSX_PART_MAX);
  });

  test('together the parts may not expand past the total limit', () => {
    const noise = (seed: number) => randomBytes(2_000, seed);
    const extra = Object.fromEntries(
      Array.from({ length: 3 }, (_, i) => [`xl/media/${i}.bin`, noise(i + 1)]),
    );
    const bytes = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))], extra });
    const small = { ...XLSX_LIMITS, totalBytes: 6_000 };
    expect(readXlsx(bytes, small)).toEqual({ ok: false, problem: 'unsafeFile' });
    expect(readXlsx(bytes, { ...small, totalBytes: 60_000 }).ok).toBe(true);
  });

  test('a part whose recorded size is understated is refused, not half read', () => {
    const big = sheetXml(
      Array.from({ length: 4000 }, (_, i) => ({ r: i + 1, cells: [{ i: `Member number ${i}` }] })),
    );
    const honest = buildXlsx({ sheets: [big] });
    const forged = forgeSizes(honest, 'xl/worksheets/sheet1.xml', 64);
    expect(readXlsx(forged)).toEqual({ ok: false, problem: 'unsafeFile' });
  });
});

describe('readXlsx: a file that lies about a size cannot cause work (the Hermes hang)', () => {
  const MB = 1024 * 1024;
  const withBomb = (zeros: number) =>
    buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      extra: { 'xl/sharedStrings.xml': new Uint8Array(zeros) },
    });
  const timed = (bytes: Uint8Array) => {
    const started = Date.now();
    const result = readXlsx(bytes);
    return { result, ms: Date.now() - started };
  };

  test('declaring 100 bytes for a part that holds far more is refused quickly (a coarse smoke bound; the work bound is in xlsx-bounded-work.test.ts)', () => {
    const bomb = forgeSizes(withBomb(64 * MB), 'xl/sharedStrings.xml', 100);
    const { result, ms } = timed(bomb);
    expect(result).toEqual({ ok: false, problem: 'unsafeFile' });
    expect(ms).toBeLessThan(500);
  });

  test('declaring a large but legal size and lying is stopped when the output passes what was declared', () => {
    const bomb = forgeSizes(withBomb(64 * MB), 'xl/sharedStrings.xml', 6 * MB);
    const { result, ms } = timed(bomb);
    expect(result).toEqual({ ok: false, problem: 'unsafeFile' });
    expect(ms).toBeLessThan(1000);
  });

  test('a small lie that passes the size checks is refused quickly (a coarse smoke bound)', () => {
    // 1 MB of zeros is about 1 KB compressed; declaring 2,000 bytes passes "stored <= declared" and the ratio floor.
    const bomb = forgeSizes(withBomb(1 * MB), 'xl/sharedStrings.xml', 2000);
    const { result, ms } = timed(bomb);
    expect(result).toEqual({ ok: false, problem: 'unsafeFile' });
    expect(ms).toBeLessThan(500);
  });

  test('a part that holds less than it declared is a damaged file, not a safe one', () => {
    const honest = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] });
    const declaredMore = forgeSizes(honest, 'xl/worksheets/sheet1.xml', 5000);
    expect(readXlsx(declaredMore)).toEqual({ ok: false, problem: 'unreadable' });
  });

  test('incompressible media, stored parts and a sheet of 2,000 members still import', () => {
    const noise = buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      extra: { 'xl/media/noise.bin': randomBytes(200_000) },
    });
    expect(readXlsx(noise).ok).toBe(true);
    const stored = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))], level: 0 });
    expect(readXlsx(stored).ok).toBe(true);
    const rows = Array.from({ length: GYM_IMPORT_ROW_MAX }, (_, i) => [`Member ${i}`, `98765${i}`]);
    const started = Date.now();
    const full = readXlsx(
      buildXlsx({ sheets: [sheetXml(textRows([['name', 'phone'], ...rows]))] }),
    );
    expect(full.ok && full.table.length).toBe(GYM_IMPORT_ROW_MAX + 1);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test('a zip with a damaged directory, or zip64 markers, is refused', () => {
    const honest = buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] });
    expect(readXlsx(honest.slice(0, honest.length - 30))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
    const damaged = Uint8Array.from(honest);
    const view = new DataView(damaged.buffer);
    for (let i = damaged.length - 22; i >= 0; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) view.setUint32(i + 16, 0xffffffff, true);
    }
    expect(readXlsx(damaged)).toEqual({ ok: false, problem: 'unsafeFile' });
  });
});

describe('readXlsx: the date system', () => {
  const workbook = (properties: string) =>
    buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      workbookProperties: properties,
    });

  test.each([
    ['<workbookPr date1904="1"/>', true],
    ['<workbookPr date1904="true"/>', true],
    ['<workbookPr date1904="0"/>', false],
    ['<workbookPr date1904="false"/>', false],
    ['<workbookPr defaultThemeVersion="164011"/>', false],
    ['', false],
  ])('%s is the 1904 system: %s', (properties, expected) => {
    expect(readXlsx(workbook(properties))).toMatchObject({ ok: true, date1904: expected });
  });

  test('an extension element whose name ends in workbookPr does not erase the flag set by the real one', () => {
    // Excel 2013 and later write <x15:workbookPr/> inside <extLst> after <sheets>; with prefixes ignored it looks identical.
    const workbookXml =
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="1"/><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets><extLst><ext uri="{140A7094}"><x15:workbookPr chartTrackingRefBase="1"/></ext></extLst></workbook>';
    const bytes = buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      workbookXml,
    });
    expect(readXlsx(bytes)).toMatchObject({ ok: true, date1904: true });
  });

  test('a flag that is not a boolean is refused rather than guessed', () => {
    expect(readXlsx(workbook('<workbookPr date1904="yes"/>'))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });
});

describe('readXlsx: elements in a namespace prefix', () => {
  const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const prefixed = (rows: ReturnType<typeof textRows>, shared?: readonly string[]) => {
    const workbook = withPrefix(
      `<?xml version="1.0"?><workbook xmlns="${NS_MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="1"/><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    );
    const rels = withPrefix(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
    );
    return buildXlsx({
      sheets: [withPrefix(sheetXml(rows))],
      workbookXml: workbook,
      extra: {
        'xl/_rels/workbook.xml.rels': strToU8(rels),
        ...(shared
          ? { 'xl/sharedStrings.xml': strToU8(withPrefix(sharedStringsXml(shared))) }
          : {}),
      },
    });
  };

  test('a sheet, workbook and relationships written with a prefix read like any other', () => {
    const result = readXlsx(
      prefixed(
        textRows([
          ['name', 'phone'],
          ['Asha Rao', '9876543210'],
        ]),
      ),
    );
    expect(result).toMatchObject({ ok: true, date1904: true });
    expect(result.ok && result.table.map((r) => r.cells)).toEqual([
      ['name', 'phone'],
      ['Asha Rao', '9876543210'],
    ]);
  });

  test('shared strings written with a prefix are read too', () => {
    const result = readXlsx(
      prefixed(
        [
          { r: 1, cells: [{ shared: 0 }] },
          { r: 2, cells: [{ shared: 1 }] },
        ],
        ['name', 'आशा राव'],
      ),
    );
    expect(result.ok && result.table.map((r) => r.cells[0])).toEqual(['name', 'आशा राव']);
  });
});

describe('readXlsx: every limit is exact', () => {
  const small = () => buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] });

  test('the limits are the numbers the plan names', () => {
    expect(XLSX_LIMITS).toEqual({
      entries: 500,
      partBytes: 8 * 1024 * 1024,
      openedBytes: 4 * 1024 * 1024,
      totalBytes: 48 * 1024 * 1024,
      openedTotalBytes: 6 * 1024 * 1024,
      ratio: 200,
      ratioFloorBytes: 64 * 1024,
    });
    expect(XLSX_SMALL_PART_MAX).toBe(512 * 1024);
  });

  test('exactly the entry limit is read, one more is refused', () => {
    const base = entrySizes(small()).length;
    const withEntries = (count: number) =>
      buildXlsx({
        sheets: [sheetXml(textRows([['name'], ['Asha']]))],
        extra: Object.fromEntries(
          Array.from({ length: count - base }, (_, i) => [`xl/media/${i}.bin`, Uint8Array.of(i)]),
        ),
      });
    expect(readXlsx(withEntries(XLSX_ENTRY_MAX)).ok).toBe(true);
    expect(readXlsx(withEntries(XLSX_ENTRY_MAX + 1))).toEqual({ ok: false, problem: 'unsafeFile' });
  });

  test('a part of exactly the part limit is read, one byte less allowed is refused', () => {
    const bytes = small();
    const largest = Math.max(...entrySizes(bytes).map((e) => e.originalSize));
    expect(readXlsx(bytes, { ...XLSX_LIMITS, partBytes: largest }).ok).toBe(true);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, partBytes: largest - 1 })).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
  });

  test('a part that is read may be at most the read limit; a part that is only listed may be larger', () => {
    const bytes = small();
    const opened = entrySizes(bytes).filter((e) =>
      [
        'xl/workbook.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/styles.xml',
        'xl/worksheets/sheet1.xml',
      ].includes(e.name),
    );
    const largest = Math.max(...opened.map((e) => e.originalSize));
    expect(readXlsx(bytes, { ...XLSX_LIMITS, openedBytes: largest }).ok).toBe(true);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, openedBytes: largest - 1 })).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
    const withMedia = buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      extra: { 'xl/media/logo.bin': randomBytes(largest + 5000) },
    });
    expect(readXlsx(withMedia, { ...XLSX_LIMITS, openedBytes: largest }).ok).toBe(true);
  });

  test('parts that add up to exactly the total limit are read, one byte less allowed is refused', () => {
    const bytes = small();
    const total = entrySizes(bytes).reduce((sum, e) => sum + e.originalSize, 0);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, totalBytes: total }).ok).toBe(true);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, totalBytes: total - 1 })).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
  });

  test('a part up to the ratio floor may compress as much as it likes; one byte above must meet the ratio', () => {
    const withZeros = (length: number) =>
      buildXlsx({
        sheets: [sheetXml(textRows([['name'], ['Asha']]))],
        extra: { 'xl/media/zeros.bin': new Uint8Array(length) },
      });
    expect(readXlsx(withZeros(XLSX_LIMITS.ratioFloorBytes)).ok).toBe(true);
    expect(readXlsx(withZeros(XLSX_LIMITS.ratioFloorBytes + 1))).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
  });

  test('above the floor, a part at exactly the ratio is read and one just over is refused', () => {
    const text = strToU8('Asha Rao 9876543210 '.repeat(8_000));
    const bytes = buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['Asha']]))],
      extra: { 'xl/media/text.bin': text },
    });
    const part = entrySizes(bytes).find((e) => e.name === 'xl/media/text.bin')!;
    expect(part.originalSize).toBeGreaterThan(XLSX_LIMITS.ratioFloorBytes);
    const ratio = part.originalSize / part.size;
    expect(ratio).toBeGreaterThan(5);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, ratio }).ok).toBe(true);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, ratio: ratio - 0.01 })).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
  });
});

describe('readXlsx: a zip that is built wrongly is refused or called damaged, never read short', () => {
  const sheet = 'xl/worksheets/sheet1.xml';
  const rows = () => sheetXml(textRows([['name'], ['Asha']]));
  const limitOf = (size: number) => size + 64 + Math.ceil(size / 1000);

  test('a part that is only listed may store at most its declared size plus a small slack', () => {
    const bytes = buildXlsx({
      sheets: [rows()],
      extra: { 'xl/media/noise.bin': randomBytes(3000) },
    });
    const part = entrySizes(bytes).find((e) => e.name === 'xl/media/noise.bin')!;
    // The smallest declared size whose slack still covers what is stored.
    let declared = part.size;
    while (limitOf(declared - 1) >= part.size) declared -= 1;
    expect(limitOf(declared)).toBeGreaterThanOrEqual(part.size);
    expect(limitOf(declared - 1)).toBeLessThan(part.size);
    expect(readXlsx(forgeSizes(bytes, 'xl/media/noise.bin', declared)).ok).toBe(true);
    expect(readXlsx(forgeSizes(bytes, 'xl/media/noise.bin', declared - 1))).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
  });

  test('a stored (uncompressed) part whose two sizes disagree is damaged', () => {
    const bytes = buildXlsx({ sheets: [rows()], level: 0 });
    const real = entrySizes(bytes).find((e) => e.name === sheet)!.originalSize;
    expect(readXlsx(forgeSizes(bytes, sheet, real + 10))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
    expect(readXlsx(forgeSizes(bytes, sheet, real - 10))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });

  test('a part whose data would run past the end of the file is damaged', () => {
    const bytes = buildXlsx({ sheets: [rows()], level: 0 });
    const forged = forgeCentralSizes(bytes, sheet, { compressed: 2_000_000, size: 2_000_000 });
    expect(readXlsx(forged)).toEqual({ ok: false, problem: 'unreadable' });
  });

  test('deflate data that is not deflate is damaged', () => {
    const bytes = buildXlsx({ sheets: [rows()] });
    expect(readXlsx(corruptEntryData(bytes, sheet))).toEqual({
      ok: false,
      problem: 'unreadable',
    });
  });

  test('two entries with the same name are refused, since readers disagree about which one counts', () => {
    const bytes = buildXlsx({
      sheets: [rows()],
      extra: { 'xl/media/aa.bin': Uint8Array.of(1), 'xl/media/bb.bin': Uint8Array.of(2) },
    });
    expect(readXlsx(bytes).ok).toBe(true);
    const duplicated = renameEntry(bytes, 'xl/media/bb.bin', 'xl/media/aa.bin');
    expect(readXlsx(duplicated)).toEqual({ ok: false, problem: 'unsafeFile' });
  });
});

describe('readXlsx: what a sheet and its parts may hold', () => {
  const CELL = GYM_IMPORT_CELL_MAX + 1;
  const longest = (rows: readonly { cells: readonly string[] }[]) =>
    Math.max(...rows.flatMap((r) => r.cells.map((c) => c.length)));
  // Not compressible enough to trip the ratio limit, so it is the cell bound that is being tested.
  const noisy = (length: number, alphabet = 'abcdefghijklmnopqrstuvwxyz') =>
    Array.from(randomBytes(length), (b) => alphabet[b % alphabet.length]).join('');

  test('a long shared string is cut to a bound, however many cells refer to it (no work or memory per reference)', () => {
    const dataRow: XlsxRow = { r: 2, cells: Array.from({ length: 200 }, () => ({ shared: 1 })) };
    const bytes = buildXlsx({
      sheets: [sheetXml([{ r: 1, cells: [{ shared: 0 }] }, dataRow])],
      shared: ['name', noisy(100_000)],
    });
    const result = table(bytes);
    expect(longest(result)).toBe(CELL);
    // 200 cells under a one-column header: the import names the row (the cell-length refusal has its own tests below).
    expect(rowsFromTable(result)).toEqual({ ok: false, problem: 'ragged', row: 2 });
  });

  test('a header row that refers to one huge string 250 times holds 250 short copies, not 250 huge ones', () => {
    const header: XlsxRow = { r: 1, cells: Array.from({ length: 250 }, () => ({ shared: 0 })) };
    const bytes = buildXlsx({
      sheets: [sheetXml([header, { r: 2, cells: [{ shared: 1 }] }])],
      shared: [noisy(1_000_000, 'ABCDEFGH'), 'Asha'],
    });
    const result = table(bytes);
    expect(longest(result)).toBe(CELL);
  });

  test('a whitespace-only huge string is bounded too, and its row is reported, not dropped', () => {
    const bytes = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ shared: 0 }] },
          { r: 2, cells: [{ shared: 1 }, { shared: 1 }] },
          { r: 3, cells: [{ shared: 2 }] },
        ]),
      ],
      shared: ['name', noisy(100_000, ' \t'), 'Asha'],
    });
    const result = table(bytes);
    expect(result.map((r) => r.row)).toEqual([1, 2, 3]);
    expect(longest(result)).toBeLessThanOrEqual(CELL);
    expect(rowsFromTable(result)).toEqual({ ok: false, problem: 'ragged', row: 2 });
  });

  test('inline and formula-string cells are cut the same way', () => {
    const long = noisy(100_000);
    const bytes = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ i: 'name' }, { i: 'email' }] },
          { r: 2, cells: [{ i: long }, { s: long }] },
        ]),
      ],
    });
    expect(longest(table(bytes))).toBe(CELL);
  });

  test('a text of exactly the cell limit is untouched; one more character is still seen as too long', () => {
    const exact = 'z'.repeat(GYM_IMPORT_CELL_MAX);
    const bytes = (text: string) =>
      buildXlsx({
        sheets: [sheetXml(textRows([['name'], [text]]))],
      });
    expect(table(bytes(exact))[1]?.cells[0]).toBe(exact);
    expect(rowsFromTable(table(bytes(exact))).ok).toBe(true);
    expect(rowsFromTable(table(bytes(`${exact}z`)))).toEqual({
      ok: false,
      problem: 'cellTooLong',
      row: 2,
    });
  });

  test('a long text that begins with blanks is not cut down to a blank row: the row is kept and says too long', () => {
    const lead = ' '.repeat(600);
    const viaShared = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ i: 'name' }] },
          { r: 2, cells: [{ shared: 0 }] },
        ]),
      ],
      shared: [`${lead}Asha`],
    });
    const inline = buildXlsx({
      sheets: [sheetXml(textRows([['name'], [`${lead}Asha`]]))],
    });
    for (const bytes of [viaShared, inline]) {
      const result = table(bytes);
      expect(result.map((r) => r.row)).toEqual([1, 2]);
      expect(rowsFromTable(result)).toEqual({ ok: false, problem: 'cellTooLong', row: 2 });
    }
  });

  test('a long shared string in a data cell is reported as too long on its row, not only cut', () => {
    const bytes = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ shared: 0 }] },
          { r: 2, cells: [{ shared: 1 }] },
        ]),
      ],
      shared: ['name', noisy(100_000)],
    });
    expect(rowsFromTable(table(bytes))).toEqual({ ok: false, problem: 'cellTooLong', row: 2 });
  });

  test('escapes that shrink a long text can not shrink it below the limit when it was cut', () => {
    // _x0041_ is one character ("A") written in 7; cutting before decoding must not make 14,000 characters look short.
    const bytes = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ i: 'name' }] },
          { r: 2, cells: [{ shared: 0 }] },
        ]),
      ],
      shared: ['_x0041_'.repeat(2000)],
    });
    expect(rowsFromTable(table(bytes))).toEqual({ ok: false, problem: 'cellTooLong', row: 2 });
    const short = buildXlsx({
      sheets: [sheetXml(textRows([['name'], ['_x0041_bc']]))],
    });
    expect(table(short)[1]?.cells[0]).toBe('Abc');
  });

  test('rows must come in increasing order of their own numbers, so an error can name the right line', () => {
    const rowsAt = (...numbers: number[]) =>
      buildXlsx({
        sheets: [
          sheetXml(numbers.map((r) => ({ r, cells: [{ i: r === numbers[0] ? 'name' : 'A' }] }))),
        ],
      });
    expect(readXlsx(rowsAt(1, 2, 5)).ok).toBe(true);
    expect(readXlsx(rowsAt(1, 2, 2))).toEqual({ ok: false, problem: 'unreadable' });
    expect(readXlsx(rowsAt(1, 3, 2))).toEqual({ ok: false, problem: 'unreadable' });
  });

  test('the workbook and relationships parts may be at most the small-part limit', () => {
    const comment = (bytes: number) =>
      `<!--${Buffer.from(randomBytes(bytes)).toString('base64')}-->`;
    const withComment = (bytes: number) =>
      buildXlsx({
        sheets: [sheetXml(textRows([['name'], ['Asha']]))],
        workbookProperties: comment(bytes),
      });
    expect(readXlsx(withComment(300_000)).ok).toBe(true);
    expect(readXlsx(withComment(400_000))).toEqual({ ok: false, problem: 'unsafeFile' });
  });

  test('the parts that are parsed may together be at most the combined limit, exactly', () => {
    const bytes = buildXlsx({
      sheets: [
        sheetXml([
          { r: 1, cells: [{ shared: 0 }] },
          { r: 2, cells: [{ shared: 1 }] },
        ]),
      ],
      shared: ['name', 'Asha'],
    });
    const parsed = entrySizes(bytes)
      .filter((e) =>
        [
          'xl/workbook.xml',
          'xl/_rels/workbook.xml.rels',
          'xl/sharedStrings.xml',
          'xl/styles.xml',
          'xl/worksheets/sheet1.xml',
        ].includes(e.name),
      )
      .reduce((sum, e) => sum + e.originalSize, 0);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, openedTotalBytes: parsed }).ok).toBe(true);
    expect(readXlsx(bytes, { ...XLSX_LIMITS, openedTotalBytes: parsed - 1 })).toEqual({
      ok: false,
      problem: 'unsafeFile',
    });
  });
});
