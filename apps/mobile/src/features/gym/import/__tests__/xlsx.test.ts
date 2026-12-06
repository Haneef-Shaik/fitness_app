import { strToU8, unzipSync, zipSync } from 'fflate';
import { GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { XLSX_ENTRY_MAX, XLSX_LIMITS, XLSX_PART_MAX, readXlsx } from '../xlsx';
import { rowsFromTable } from '../table';
import {
  buildXlsx,
  randomBytes,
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
          { r: 2, cells: [{ i: 'Asha' }, { n: '9.87654E+09' }, { n: '46023' }] },
          { r: 3, cells: [{ i: 'Ravi' }, { n: '9876543211' }, { n: '46024' }] },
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

  test('declaring 100 bytes for a part that holds far more is refused at once, before any inflate', () => {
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

  test('a small lie that passes the size checks is stopped after a few hundred bytes of work', () => {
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
    const result = readXlsx(workbook(properties));
    expect(result.ok && result.date1904).toBe(expected);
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
    expect(result.ok && result.date1904).toBe(true);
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

/** What the zip says about each entry: its name, stored size and expanded size. */
function entrySizes(zip: Uint8Array) {
  const found: { name: string; size: number; originalSize: number }[] = [];
  unzipSync(zip, {
    filter: (file) => {
      found.push({ name: file.name, size: file.size, originalSize: file.originalSize });
      return false;
    },
  });
  return found;
}

describe('readXlsx: every limit is exact', () => {
  const small = () => buildXlsx({ sheets: [sheetXml(textRows([['name'], ['Asha']]))] });

  test('the limits are the numbers the plan names', () => {
    expect(XLSX_LIMITS).toEqual({
      entries: 500,
      partBytes: 8 * 1024 * 1024,
      openedBytes: 4 * 1024 * 1024,
      totalBytes: 48 * 1024 * 1024,
      ratio: 200,
      ratioFloorBytes: 64 * 1024,
    });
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
      ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml'].includes(
        e.name,
      ),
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

/** Rewrites the recorded uncompressed size of one entry, in its local header and in the central directory. */
function forgeSizes(zip: Uint8Array, name: string, size: number): Uint8Array {
  const copy = Uint8Array.from(zip);
  const view = new DataView(copy.buffer);
  const nameBytes = strToU8(name);
  const matches = (at: number, length: number) =>
    nameBytes.length === length && nameBytes.every((b, i) => copy[at + i] === b);
  for (let i = 0; i + 46 < copy.length; i += 1) {
    if (view.getUint32(i, true) === 0x04034b50) {
      const length = view.getUint16(i + 26, true);
      if (matches(i + 30, length)) view.setUint32(i + 22, size, true);
    } else if (view.getUint32(i, true) === 0x02014b50) {
      const length = view.getUint16(i + 28, true);
      if (matches(i + 46, length)) view.setUint32(i + 24, size, true);
    }
  }
  return copy;
}
