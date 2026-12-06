// G17.app evidence (attempt 4): makes the extra files for the device re-walk. Nothing here is a real person's data.
//   node docs/evidence/G17.app/make-attempt4-fixtures.mjs <empty output directory>
// Writes, next to each other:
//   members-spaced-phones-devanagari-crlf.csv  150 members, Devanagari names, CRLF, phones written four ways
//   members-spaced-phones-expected.csv         the same 150 members with the phones as the app should save them
//   members-prefixed-xml.xlsx                  sample-150-members.xlsx with every XML tag in a namespace prefix (x:)
//   members-date1904.xlsx                      5 members, dates stored in the 1904 date system
//   members-date1904-expected.csv              what that workbook must save (for readback-import.mjs, EXPECTED_CSV)
//   members-date1900.xlsx                      5 members, dates stored as date-formatted serials in the 1900 system
//   members-date1900-expected.csv              what that workbook must save
//   members-general-number-dates.xlsx          2 members whose date cells hold a plain number (25000, 20000: General format,
//                                              no date style); the app must flag them, never save them as dates
//   members-general-number-1904.xlsx           the same in the 1904 system (25000 would be 1972-06-12 there)
//   members-2000-rows.xlsx                     2,000 synthetic members, an honest large sheet, for timing
//   worst-in-limit.xlsx                        the most work a file inside every limit can ask of the phone: a sheet of 4 MB
//                                              of blank rows and 2 MB of shared strings nothing refers to, 6 MB together
//   bomb-declares-100-bytes.xlsx               a part that holds ~1 GB of zeros but declares 100 bytes
//   bomb-declares-3mb.xlsx                     the same part declaring 3 MB, under the 4 MB limit for a part that is read:
//                                              passes every size check and is stopped by the bounded inflate
//   bomb-declares-6mb.xlsx                     the same part declaring 6 MB, over that limit
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? '');
if (!process.argv[2])
  throw new Error('usage: node make-attempt4-fixtures.mjs <empty output directory>');
if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty`);
mkdirSync(out, { recursive: true });

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const escapeXml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 1. Phones as people write them, Devanagari names, CRLF.
const FIRST = ['आरव', 'आशा', 'रवि', 'मीना', 'सीमा', 'अनिल', 'कविता', 'राहुल', 'पूजा', 'विकास'];
const LAST = ['राव', 'कुमार', 'शर्मा', 'अय्यर', 'पटेल', 'सिंह', 'गुप्ता'];
const [head, ...lines] = readFileSync(join(here, 'sample-150-members.csv'), 'utf8')
  .trimEnd()
  .split('\n');
const columns = head.split(',');
const nameAt = columns.indexOf('name');
const phoneAt = columns.indexOf('phone');
const shapes = [
  (d) => `+91 ${d.slice(0, 5)} ${d.slice(5)}`,
  (d) => `${d.slice(0, 5)} ${d.slice(5)}`,
  (d) => `91${d}`,
  (d) => `0${d}`,
];
const expected = [head];
const written = [head];
lines.forEach((line, i) => {
  const cells = line.split(',');
  cells[nameAt] =
    `${FIRST[i % FIRST.length]} ${LAST[(i * 3) % LAST.length]} ${String(i + 1).padStart(3, '0')}`;
  expected.push(cells.join(','));
  const phone = cells[phoneAt];
  cells[phoneAt] = shapes[i % shapes.length](phone);
  written.push(cells.join(','));
});
writeFileSync(
  join(out, 'members-spaced-phones-devanagari-crlf.csv'),
  `${written.join('\r\n')}\r\n`,
);
writeFileSync(join(out, 'members-spaced-phones-expected.csv'), `${expected.join('\n')}\n`);

// 2. The sample workbook with every tag in a namespace prefix.
const prefix = (xml) =>
  xml.replace(/<(\/?)([A-Za-z][\w-]*)/g, '<$1x:$2').replace(/xmlns="/g, 'xmlns:x="');
const sample = unzipSync(new Uint8Array(readFileSync(join(here, 'sample-150-members.xlsx'))));
const prefixed = Object.fromEntries(
  Object.entries(sample).map(([name, data]) => [
    name,
    (name.startsWith('xl/') && name.endsWith('.xml')) ||
    (name.endsWith('.rels') && name.startsWith('xl/'))
      ? strToU8(prefix(strFromU8(data)))
      : data,
  ]),
);
writeFileSync(join(out, 'members-prefixed-xml.xlsx'), zipSync(prefixed));

// The styles part Excel writes for a sheet with dates: cell style 0 is General, cell style 1 is the date format 14.
// A number is a date only when its cell has style 1; a bare number (style 0, no s attribute) is just a number.
const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><fonts count="1"><font/></fonts><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" xfId="0"/><xf numFmtId="14" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
const DATE_STYLE = 1;
const date = (serial) => ({ date: serial });

// A small workbook builder: inline strings and numbers, the parts Excel always writes.
const workbook = (sheet, properties = '') =>
  zipSync({
    '[Content_Types].xml': strToU8(
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
    ),
    'xl/workbook.xml': strToU8(
      `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}">${properties}<sheets><sheet name="Members" sheetId="1" r:id="rId1"/></sheets><extLst><ext uri="{140A7094-0E35-4892-8432-C4D2E57EDEB5}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:workbookPr chartTrackingRefBase="1"/></ext></extLst></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `${XML}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(STYLES),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  });
const col = (i) => String.fromCharCode(65 + i);
const cell = (r, i, value) =>
  typeof value === 'object'
    ? `<c r="${col(i)}${r}" s="${DATE_STYLE}"><v>${value.date}</v></c>`
    : typeof value === 'number'
      ? `<c r="${col(i)}${r}"><v>${value}</v></c>`
      : `<c r="${col(i)}${r}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
const sheetOf = (table) =>
  `${XML}<worksheet xmlns="${MAIN}"><sheetData>${table
    .map((cells, r) => `<row r="${r + 1}">${cells.map((v, i) => cell(r + 1, i, v)).join('')}</row>`)
    .join('')}</sheetData></worksheet>`;

// 3. Dates in the 1904 system: serial 0 is 1904-01-01 (the 1900 system counts 1,462 days more for the same day).
const serial1904 = (iso) => Math.round((Date.parse(iso) - Date.UTC(1904, 0, 1)) / 86_400_000);
const days = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'];
const endOf = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};
writeFileSync(
  join(out, 'members-date1904.xlsx'),
  workbook(
    sheetOf([
      ['name', 'phone', 'joined_on', 'age_status', 'plan_code', 'starts_on', 'ends_on'],
      ...days.map((d, i) => [
        `Date Check ${i + 1}`,
        `910000000${i + 1}`,
        date(serial1904(d)),
        'adult',
        'MON',
        date(serial1904(d)),
        date(serial1904(endOf(d))),
      ]),
    ]),
    '<workbookPr date1904="1"/>',
  ),
);

// What the 1904 workbook must save, as a CSV that readback-import.mjs can compare with (EXPECTED_CSV).
writeFileSync(
  join(out, 'members-date1904-expected.csv'),
  `${[
    'external_member_id,name,phone,email,age_status,joined_on,plan_code,starts_on,ends_on,opening_due,tags',
    ...days.map(
      (d, i) => `,Date Check ${i + 1},910000000${i + 1},,adult,${d},MON,${d},${endOf(d)},,`,
    ),
  ].join('\n')}\n`,
);

// 3b. Dates in the 1900 system (the usual one), date-formatted: serial 1 is 1900-01-01, and from 61 on a serial is the days
// since 1899-12-30 (Excel's leap-year bug for 1900 is why).
const serial1900 = (iso) => Math.round((Date.parse(iso) - Date.UTC(1899, 11, 30)) / 86_400_000);
const days1900 = ['2026-02-01', '2026-02-02', '2026-02-03', '2026-02-04', '2026-02-05'];
const HEADER_DATES = [
  'name',
  'phone',
  'joined_on',
  'age_status',
  'plan_code',
  'starts_on',
  'ends_on',
];
writeFileSync(
  join(out, 'members-date1900.xlsx'),
  workbook(
    sheetOf([
      HEADER_DATES,
      ...days1900.map((d, i) => [
        `Date1900 Check ${i + 1}`,
        `920000000${i + 1}`,
        date(serial1900(d)),
        'adult',
        'MON',
        date(serial1900(d)),
        date(serial1900(endOf(d))),
      ]),
    ]),
  ),
);
writeFileSync(
  join(out, 'members-date1900-expected.csv'),
  `${[
    'external_member_id,name,phone,email,age_status,joined_on,plan_code,starts_on,ends_on,opening_due,tags',
    ...days1900.map(
      (d, i) => `,Date1900 Check ${i + 1},920000000${i + 1},,adult,${d},MON,${d},${endOf(d)},,`,
    ),
  ].join('\n')}\n`,
);

// 3c. A plain number in a date column: General format, no date style. 25000 is 1968-06-11 as a 1900 serial and 1972-06-12 as a
// 1904 serial; it is not a date here (an amount, an id), so the app sends it as written and the row is flagged.
const generalNumbers = (properties = '') =>
  workbook(
    sheetOf([
      HEADER_DATES,
      ['Plain Number 1', '9300000001', 25000, 'adult', 'MON', 25000, 25000],
      ['Plain Number 2', '9300000002', 20000, 'adult', 'MON', 20000, 20000],
    ]),
    properties,
  );
writeFileSync(join(out, 'members-general-number-dates.xlsx'), generalNumbers());
writeFileSync(
  join(out, 'members-general-number-1904.xlsx'),
  generalNumbers('<workbookPr date1904="1"/>'),
);

// 4. An honest large sheet: 2,000 members with shared strings, as a spreadsheet program saves them.
const strings = [];
const index = new Map();
const shared = (t) => {
  if (!index.has(t)) {
    index.set(t, strings.length);
    strings.push(t);
  }
  return index.get(t);
};
const big = [['external_member_id', 'name', 'phone', 'email', 'age_status', 'joined_on', 'tags']];
for (let i = 1; i <= 2000; i += 1) {
  big.push([
    `BIG-${String(i).padStart(4, '0')}`,
    `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]} ${String(i).padStart(4, '0')}`,
    `91${String(10_000_000 + i).padStart(8, '0')}`,
    `big${i}@example.invalid`,
    'adult',
    '2026-01-04',
    'evening',
  ]);
}
const bigRows = big
  .map(
    (cells, r) =>
      `<row r="${r + 1}" spans="1:7">${cells
        .map((v, i) => `<c r="${col(i)}${r + 1}" t="s"><v>${shared(v)}</v></c>`)
        .join('')}</row>`,
  )
  .join('');
const bigZip = workbook(
  `${XML}<worksheet xmlns="${MAIN}"><sheetData>${bigRows}</sheetData></worksheet>`,
);
const bigParts = unzipSync(bigZip);
bigParts['xl/sharedStrings.xml'] = strToU8(
  `${XML}<sst xmlns="${MAIN}" count="${strings.length}" uniqueCount="${strings.length}">${strings
    .map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`)
    .join('')}</sst>`,
);
bigParts['xl/_rels/workbook.xml.rels'] = strToU8(
  `${XML}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
);
writeFileSync(join(out, 'members-2000-rows.xlsx'), zipSync(bigParts));

// 4b. The worst file inside every limit: the sheet and the shared strings are as large as the 6 MB parse budget allows, so the
// phone parses all of it, and almost none of it is data. Rows count up (so the sheet does not compress 200 times and trip the
// ratio limit) and the strings are noise nothing refers to. One real member comes first, so the file is an import.
const SHEET_BYTES = 4_194_304 - 2_000; // under the 4 MB cap for a part that is read
const SST_BYTES = 6_291_456 - SHEET_BYTES - 6_000; // the rest of the 6 MB budget, with room for the small parts
const head1 = `${XML}<worksheet xmlns="${MAIN}"><sheetData><row r="1">${cell(1, 0, 'name')}${cell(1, 1, 'phone')}</row><row r="2">${cell(2, 0, 'Worst Case')}${cell(2, 1, '9400000001')}</row>`;
let blank = '';
for (let r = 3; head1.length + blank.length < SHEET_BYTES - 40; r += 1) {
  blank += `<row r="${r}"><c r="A${r}"/><c r="B${r}"/><c r="C${r}"/></row>`;
}
const noise = (length) => {
  let state = 12345;
  let text = '';
  while (text.length < length) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    text += (state >> 8).toString(36);
  }
  return text.slice(0, length);
};
const worst = workbook(`${head1}${blank}</sheetData></worksheet>`);
const worstParts = unzipSync(worst);
worstParts['xl/sharedStrings.xml'] = strToU8(
  `${XML}<sst xmlns="${MAIN}" count="0" uniqueCount="1"><si><t>${noise(SST_BYTES - 200)}</t></si></sst>`,
);
worstParts['xl/_rels/workbook.xml.rels'] = strToU8(
  `${XML}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
);
writeFileSync(join(out, 'worst-in-limit.xlsx'), zipSync(worstParts));

// 5. A part that holds about 1 GB of zeros (about 1 MB compressed) while its headers say something much smaller.
const forgeSizes = (zip, name, size) => {
  const copy = Uint8Array.from(zip);
  const view = new DataView(copy.buffer);
  const wanted = strToU8(name);
  const matches = (at, length) =>
    wanted.length === length && wanted.every((b, i) => copy[at + i] === b);
  for (let i = 0; i + 46 < copy.length; i += 1) {
    if (view.getUint32(i, true) === 0x04034b50) {
      if (matches(i + 30, view.getUint16(i + 26, true))) view.setUint32(i + 22, size, true);
    } else if (view.getUint32(i, true) === 0x02014b50) {
      if (matches(i + 46, view.getUint16(i + 28, true))) view.setUint32(i + 24, size, true);
    }
  }
  return copy;
};
const bombParts = unzipSync(workbook(sheetOf([['name'], ['Asha Rao']])));
bombParts['xl/sharedStrings.xml'] = new Uint8Array(1024 * 1024 * 1024);
const bomb = zipSync(bombParts);
writeFileSync(
  join(out, 'bomb-declares-100-bytes.xlsx'),
  forgeSizes(bomb, 'xl/sharedStrings.xml', 100),
);
writeFileSync(
  join(out, 'bomb-declares-3mb.xlsx'),
  forgeSizes(bomb, 'xl/sharedStrings.xml', 3 * 1024 * 1024),
);
writeFileSync(
  join(out, 'bomb-declares-6mb.xlsx'),
  forgeSizes(bomb, 'xl/sharedStrings.xml', 6 * 1024 * 1024),
);
console.log(`wrote ${readdirSync(out).length} files to ${out}`);
