import { strToU8, unzipSync, zipSync } from 'fflate';

/** Byte-level builders for the import file tests: every real-world file shape is made here, so no binary is committed. */

export const HEADER =
  'external_member_id,name,phone,email,age_status,joined_on,plan_code,starts_on,ends_on,opening_due,tags';

export const utf8 = (text: string): Uint8Array => strToU8(text);

export const utf8Bom = (text: string): Uint8Array =>
  Uint8Array.from([0xef, 0xbb, 0xbf, ...strToU8(text)]);

export function utf16(text: string, order: 'le' | 'be', bom: boolean): Uint8Array {
  const out: number[] = bom ? (order === 'le' ? [0xff, 0xfe] : [0xfe, 0xff]) : [];
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    const hi = unit >> 8;
    const lo = unit & 0xff;
    out.push(...(order === 'le' ? [lo, hi] : [hi, lo]));
  }
  return Uint8Array.from(out);
}

const WIN1252: Readonly<Record<string, number>> = {
  '€': 0x80,
  '‚': 0x82,
  ƒ: 0x83,
  '„': 0x84,
  '…': 0x85,
  '†': 0x86,
  '‡': 0x87,
  '‰': 0x89,
  Š: 0x8a,
  '‹': 0x8b,
  Œ: 0x8c,
  Ž: 0x8e,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '™': 0x99,
  š: 0x9a,
  '›': 0x9b,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};

/** Windows-1252 bytes, as an older Excel on Windows writes "Save as CSV". */
export function windows1252(text: string): Uint8Array {
  return Uint8Array.from([...text].map((char) => WIN1252[char] ?? char.charCodeAt(0)));
}

/** Deterministic pseudo-random bytes (a fixed seed, so a failure repeats). */
export function randomBytes(length: number, seed = 7): Uint8Array {
  let state = seed;
  return Uint8Array.from({ length }, () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >> 16) & 0xff;
  });
}

export const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);

/** The signature of an old binary .xls (OLE2 compound file). */
export const XLS_BYTES = Uint8Array.from([
  0xd0,
  0xcf,
  0x11,
  0xe0,
  0xa1,
  0xb1,
  0x1a,
  0xe1,
  ...randomBytes(600, 3),
]);

export type XlsxCell =
  | { readonly s: string }
  /** A number; `style` is its index in the styles part's cellXfs (the `s` attribute), absent for General. */
  | { readonly n: string; readonly style?: number | undefined }
  | { readonly i: string }
  | { readonly shared: number };

export interface XlsxRow {
  readonly r: number;
  /** Cells by 0-based column; `null` leaves a gap, so the XML is sparse like a real file. */
  readonly cells: readonly (XlsxCell | null)[];
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const colName = (index: number): string => {
  let n = index;
  let name = '';
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
};

export function sheetXml(rows: readonly XlsxRow[]): string {
  const body = rows
    .map((row) => {
      const cells = row.cells
        .map((cell, index) => {
          if (!cell) return '';
          const ref = `${colName(index)}${row.r}`;
          if ('shared' in cell) return `<c r="${ref}" t="s"><v>${cell.shared}</v></c>`;
          if ('n' in cell) {
            const style = cell.style === undefined ? '' : ` s="${cell.style}"`;
            return `<c r="${ref}"${style}><v>${cell.n}</v></c>`;
          }
          if ('i' in cell) {
            return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(cell.i)}</t></is></c>`;
          }
          return `<c r="${ref}" t="str"><v>${escapeXml(cell.s)}</v></c>`;
        })
        .join('');
      return `<row r="${row.r}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

export function sharedStringsXml(strings: readonly string[]): string {
  const items = strings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${items}</sst>`;
}

const WORKBOOK = (sheets: readonly { name: string; rId: string }[], properties = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${properties}<sheets>${sheets
    .map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="${s.rId}"/>`)
    .join('')}</sheets></workbook>`;

const RELS = (sheets: readonly { rId: string; target: string }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map(
      (s) =>
        `<Relationship Id="${s.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.target}"/>`,
    )
    .join('')}</Relationships>`;

const STYLES_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const escapeAttr = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * A styles part: cellXfs holds one xf per number format id given, in order (so a cell's `s="1"` is the second id), and
 * `formats` names the custom ones. cellStyleXfs holds three decoys with the date format 14, which a reader must not
 * count as cell styles.
 */
export function stylesXml(
  numFmtIds: readonly number[],
  formats: Readonly<Record<number, string>> = {},
): string {
  const custom = Object.entries(formats)
    .map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${escapeAttr(code)}"/>`)
    .join('');
  const decoys = '<xf numFmtId="14"/>'.repeat(3);
  const xfs = numFmtIds.map((id) => `<xf numFmtId="${id}" applyNumberFormat="1"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${STYLES_NS}">${
    custom ? `<numFmts count="${Object.keys(formats).length}">${custom}</numFmts>` : ''
  }<fonts count="1"><font/></fonts><cellStyleXfs count="3">${decoys}</cellStyleXfs><cellXfs count="${numFmtIds.length}">${xfs}</cellXfs></styleSheet>`;
}

/** Style 0 is General and style 1 is the built-in date format 14 (m/d/yyyy): what a spreadsheet does for a date cell. */
export const DATE_STYLE = 1;
const DEFAULT_STYLES = stylesXml([0, 14]);

export interface XlsxSpec {
  /** The sheets in workbook order; the first one is the one the import reads. */
  readonly sheets: readonly string[];
  readonly shared?: readonly string[];
  /** Raw extra entries (for example a hostile one). */
  readonly extra?: Readonly<Record<string, Uint8Array>>;
  readonly workbookXml?: string;
  /** Raw XML placed before the sheet list in the generated workbook, for example `<workbookPr date1904="1"/>`. */
  readonly workbookProperties?: string;
  /** The styles part: the default has General and a date style (`DATE_STYLE`); `null` leaves the part out. */
  readonly stylesXml?: string | null;
  /** 0 stores every part uncompressed; the default is the usual deflate. */
  readonly level?: 0 | 6;
}

/** A real zip with the parts of an .xlsx the reader needs. Sheet n is stored as xl/worksheets/sheet{n}.xml. */
export function buildXlsx(spec: XlsxSpec): Uint8Array {
  const sheets = spec.sheets.map((_, i) => ({
    name: `Sheet${i + 1}`,
    rId: `rId${i + 1}`,
    target: `worksheets/sheet${i + 1}.xml`,
  }));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'xl/workbook.xml': strToU8(spec.workbookXml ?? WORKBOOK(sheets, spec.workbookProperties)),
    'xl/_rels/workbook.xml.rels': strToU8(RELS(sheets)),
    ...Object.fromEntries(
      spec.sheets.map((xml, i) => [`xl/worksheets/sheet${i + 1}.xml`, strToU8(xml)]),
    ),
    ...(spec.shared ? { 'xl/sharedStrings.xml': strToU8(sharedStringsXml(spec.shared)) } : {}),
    ...(spec.stylesXml === null
      ? {}
      : { 'xl/styles.xml': strToU8(spec.stylesXml ?? DEFAULT_STYLES) }),
    ...spec.extra,
  };
  return zipSync(files, { level: spec.level ?? 6 });
}

/** A header row plus data rows, all as inline strings, in the template's column order. */
export function textRows(table: readonly (readonly string[])[], firstRow = 1): XlsxRow[] {
  return table.map((cells, index) => ({
    r: firstRow + index,
    cells: cells.map((value) => (value === '' ? null : { i: value })),
  }));
}

/**
 * The same part with every element in a namespace prefix, as the OpenXML SDK and some exporters write it
 * (`<x:worksheet xmlns:x="...">`): the default namespace becomes the prefix, and every tag carries it.
 */
export function withPrefix(xml: string, prefix = 'x'): string {
  return xml
    .replace(/<(\/?)([A-Za-z][\w-]*)/g, `<$1${prefix}:$2`)
    .replace(/xmlns="/g, `xmlns:${prefix}="`);
}

/** What the zip says about each entry: its name, stored size and expanded size. */
export function entrySizes(zip: Uint8Array) {
  const found: { name: string; size: number; originalSize: number }[] = [];
  unzipSync(zip, {
    filter: (file) => {
      found.push({ name: file.name, size: file.size, originalSize: file.originalSize });
      return false;
    },
  });
  return found;
}

/** Rewrites the recorded uncompressed size of one entry, in its local header and in the central directory. */
export function forgeSizes(zip: Uint8Array, name: string, size: number): Uint8Array {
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

/** Rewrites the stored (compressed) size and the expanded size of one entry in the central directory only. */
export function forgeCentralSizes(
  zip: Uint8Array,
  name: string,
  sizes: { readonly compressed: number; readonly size: number },
): Uint8Array {
  const copy = Uint8Array.from(zip);
  const view = new DataView(copy.buffer);
  const nameBytes = strToU8(name);
  for (let i = 0; i + 46 < copy.length; i += 1) {
    if (view.getUint32(i, true) !== 0x02014b50) continue;
    const length = view.getUint16(i + 28, true);
    if (nameBytes.length === length && nameBytes.every((b, k) => copy[i + 46 + k] === b)) {
      view.setUint32(i + 20, sizes.compressed, true);
      view.setUint32(i + 24, sizes.size, true);
    }
  }
  return copy;
}

/** Overwrites the first bytes of an entry's data (found through its local header) with bytes that are not deflate. */
export function corruptEntryData(zip: Uint8Array, name: string): Uint8Array {
  const copy = Uint8Array.from(zip);
  const view = new DataView(copy.buffer);
  const nameBytes = strToU8(name);
  for (let i = 0; i + 30 < copy.length; i += 1) {
    if (view.getUint32(i, true) !== 0x04034b50) continue;
    const length = view.getUint16(i + 26, true);
    if (nameBytes.length === length && nameBytes.every((b, k) => copy[i + 30 + k] === b)) {
      const data = i + 30 + length + view.getUint16(i + 28, true);
      copy.fill(0xff, data, data + 8);
    }
  }
  return copy;
}

/** Renames an entry to a name of the same length, in the local header and the central directory. */
export function renameEntry(zip: Uint8Array, from: string, to: string): Uint8Array {
  if (from.length !== to.length) throw new Error('names must have the same length');
  const copy = Uint8Array.from(zip);
  const a = strToU8(from);
  const b = strToU8(to);
  for (let i = 0; i + a.length <= copy.length; i += 1) {
    if (a.every((byte, k) => copy[i + k] === byte)) copy.set(b, i);
  }
  return copy;
}
