// G17.app evidence: makes the files that were pushed to the emulator's Downloads folder for the import journey.
//   node docs/evidence/G17.app/make-device-fixtures.mjs <empty output directory>
// The committed samples (sample-150-members.csv and .xlsx) are copied as they are. The rest are made from the CSV sample or
// are deliberate garbage, so the refusals can be shown on the real picker: nothing here is a real person's data.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? '');
if (!process.argv[2])
  throw new Error('usage: node make-device-fixtures.mjs <empty output directory>');
if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty`);
mkdirSync(out, { recursive: true });

const csv = readFileSync(join(here, 'sample-150-members.csv'), 'utf8');
copyFileSync(join(here, 'sample-150-members.csv'), join(out, 'sample-150-members.csv'));
copyFileSync(join(here, 'sample-150-members.xlsx'), join(out, 'sample-150-members.xlsx'));

// The same 150 rows, saved the way other spreadsheet programs save them.
const utf16 = (text) => {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes.set([0xff, 0xfe]);
  for (let i = 0; i < text.length; i += 1) {
    bytes[2 + i * 2] = text.charCodeAt(i) & 0xff;
    bytes[3 + i * 2] = text.charCodeAt(i) >> 8;
  }
  return bytes;
};
writeFileSync(join(out, 'sample-utf16.csv'), utf16(csv));
// A semicolon file as a spreadsheet writes it where the decimal mark is a comma: a cell that holds a semicolon (the tags
// "weights;student") is quoted. `sample-semicolon-unquoted.csv` swaps the delimiter without quoting, which is a broken file:
// the app must refuse it with the row number instead of reading it wrongly.
const semicolon = (text) =>
  text
    .trimEnd()
    .split('\n')
    .map((line) =>
      line
        .split(',')
        .map((cell) => (cell.includes(';') ? `"${cell}"` : cell))
        .join(';'),
    )
    .join('\n');
writeFileSync(join(out, 'sample-semicolon.csv'), `${semicolon(csv)}\n`);
writeFileSync(join(out, 'sample-semicolon-unquoted.csv'), csv.replace(/,/g, ';'));

// Garbage, each named like a member file.
writeFileSync(join(out, 'empty.csv'), new Uint8Array());
let state = 7;
writeFileSync(
  join(out, 'garbage.csv'),
  Uint8Array.from({ length: 4096 }, () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >> 16) & 0xff;
  }),
);
writeFileSync(
  join(out, 'old-workbook.xls'),
  Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Uint8Array(500)]),
);
writeFileSync(join(out, 'no-header.csv'), 'Asha Rao,9876500001\nRavi Kumar,9876500002\n');

// A workbook whose phone column is numeric, one rounded (9.87654E+09) and one whole, as a spreadsheet can save it.
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const inline = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
const sheet =
  `<worksheet xmlns="${main}"><sheetData>` +
  `<row r="1">${inline('A1', 'name')}${inline('B1', 'phone')}${inline('C1', 'joined_on')}${inline('D1', 'age_status')}</row>` +
  `<row r="2">${inline('A2', 'Asha Numeric')}<c r="B2"><v>9.87654E+09</v></c><c r="C2" s="1"><v>46023</v></c>${inline('D2', 'adult')}</row>` +
  `<row r="3">${inline('A3', 'Ravi Numeric')}<c r="B3"><v>9876500002</v></c><c r="C3" s="1"><v>46024</v></c>${inline('D3', 'adult')}</row>` +
  `</sheetData></worksheet>`;
writeFileSync(
  join(out, 'numeric-phone.xlsx'),
  zipSync({
    'xl/workbook.xml': strToU8(
      `<workbook xmlns="${main}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Members" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    // Style 1 is the date format 14: only a number in a date-styled cell is read as a date.
    'xl/styles.xml': strToU8(
      `<styleSheet xmlns="${main}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  }),
);
console.log(`wrote ${readdirSync(out).length} files to ${out}`);
