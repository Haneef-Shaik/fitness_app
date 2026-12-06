// G17.app evidence: builds sample-150-members.xlsx from sample-150-members.csv, byte for byte the same every time.
//   node docs/evidence/G17.app/make-sample-xlsx.mjs
// An .xlsx is a zip of XML. This writes the smallest valid one (one sheet, shared strings, every cell text, as a
// spreadsheet program saves a column formatted as Text), so a phone number's digits survive. The app's own tests
// read both sample files and require the same 150 rows from each.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const here = dirname(fileURLToPath(import.meta.url));
const lines = readFileSync(join(here, 'sample-150-members.csv'), 'utf8').trimEnd().split('\n');
const table = lines.map((line) => line.split(','));

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const column = (index) => String.fromCharCode(65 + index);

const strings = [];
const indexOf = new Map();
const shared = (text) => {
  if (!indexOf.has(text)) {
    indexOf.set(text, strings.length);
    strings.push(text);
  }
  return indexOf.get(text);
};

const rows = table
  .map((cells, r) => {
    const body = cells
      .map((cell, c) =>
        cell === '' ? '' : `<c r="${column(c)}${r + 1}" t="s"><v>${shared(cell)}</v></c>`,
      )
      .join('');
    return `<row r="${r + 1}">${body}</row>`;
  })
  .join('');

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';

const files = {
  '[Content_Types].xml': `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
  '_rels/.rels': `${xml}<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `${xml}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Members" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml': `${xml}<worksheet xmlns="${main}"><sheetData>${rows}</sheetData></worksheet>`,
  'xl/sharedStrings.xml': `${xml}<sst xmlns="${main}" count="${strings.length}" uniqueCount="${strings.length}">${strings
    .map((s) => `<si><t xml:space="preserve">${escape(s)}</t></si>`)
    .join('')}</sst>`,
};

const mtime = Date.UTC(2026, 0, 1);
const entries = Object.fromEntries(
  Object.entries(files).map(([name, text]) => [name, [strToU8(text), { mtime, level: 9 }]]),
);
const out = join(here, 'sample-150-members.xlsx');
writeFileSync(out, zipSync(entries));
console.log(`wrote ${out}: ${table.length - 1} members, ${strings.length} shared strings`);
