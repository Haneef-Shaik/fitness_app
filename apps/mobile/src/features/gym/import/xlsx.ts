import { strFromU8 } from 'fflate';
import { GYM_IMPORT_CELL_MAX, GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { readDateStyles } from './date-styles';
import type { ReadProblem, TableRow } from './table';
import { XmlError, decodeEscapedCodes, scanXml } from './xml-scan';
import { ZipError, readZipEntries, readZipEntry, type ZipEntry } from './zip-read';

/**
 * Reads the first sheet of an .xlsx file into a table (PRD 12.3). An .xlsx is a zip of XML, so the file is checked
 * before and while it is opened: how many entries, how large each part and all parts together may be, how much a part
 * may expand, and that an entry never holds more than it declared. A file that breaks a limit is refused before a byte
 * of it is expanded, and a file that lies about a size is stopped after a few hundred bytes of work (zip-read.ts). Only
 * the parts needed are opened, and no DTD or entity is ever expanded. The cell styles are read too (the styles part),
 * because a number is a date only when its cell is formatted as one.
 */

export const XLSX_ENTRY_MAX = 500;
/** Any part of the zip, read or not (a logo is only listed). */
export const XLSX_PART_MAX = 8 * 1024 * 1024;
/**
 * A part that is expanded and parsed: the workbook, its relationships, the shared strings and the first sheet. Measured on
 * the Android release build (Hermes): a 2,000-member workbook (0.52 MB of sheet XML, 0.44 MB of shared strings) parses in
 * 3.1 s, so about 3 s per megabyte of XML; a real Excel sheet of that size is 0.5 to 1.5 MB. 4 MB per part leaves room over
 * a real file, and bounds the worst case: a part that lies about its size is stopped at 4 MB of output, 4.7 s at 3 MB.
 */
export const XLSX_OPENED_MAX = 4 * 1024 * 1024;
/** The workbook, its relationships and the styles are a few kilobytes in a real file; nothing about them needs more than this. */
export const XLSX_SMALL_PART_MAX = 512 * 1024;
/** The parts that are parsed, all together: the workbook, relationships, shared strings, styles and sheet (parsing is the slow part). */
export const XLSX_OPENED_TOTAL_MAX = 6 * 1024 * 1024;
export const XLSX_TOTAL_MAX = 48 * 1024 * 1024;
/** A part of at most this size may compress as much as it likes; above it, the ratio below applies. */
export const XLSX_RATIO_FLOOR = 64 * 1024;
export const XLSX_RATIO_MAX = 200;
const COLUMN_MAX = 256;
/**
 * A cell is kept up to one character past the cell limit: enough for the import to say "too long" on its row, and no
 * more, so a cell that many cells point at costs nothing per reference. The raw text is cut before escapes such as
 * `_x0041_` (7 characters for 1) are decoded, at a length where even all-escapes text decodes to more than the limit,
 * so cutting can never make a long text look short.
 */
const CELL_KEEP = GYM_IMPORT_CELL_MAX + 1;
const CELL_RAW_MAX = 4096;
/** Past this many non-empty rows the sheet cannot be an import, so the rest is not read. */
const ROW_STOP = GYM_IMPORT_ROW_MAX + 1000;

export interface XlsxLimits {
  readonly entries: number;
  readonly partBytes: number;
  readonly openedBytes: number;
  readonly openedTotalBytes: number;
  readonly totalBytes: number;
  readonly ratio: number;
  readonly ratioFloorBytes: number;
}

export const XLSX_LIMITS: XlsxLimits = {
  entries: XLSX_ENTRY_MAX,
  partBytes: XLSX_PART_MAX,
  openedBytes: XLSX_OPENED_MAX,
  openedTotalBytes: XLSX_OPENED_TOTAL_MAX,
  totalBytes: XLSX_TOTAL_MAX,
  ratio: XLSX_RATIO_MAX,
  ratioFloorBytes: XLSX_RATIO_FLOOR,
};

export type XlsxProblem = Extract<
  ReadProblem,
  'unsafeFile' | 'unreadable' | 'unsupportedType' | 'empty' | 'tooManyRows'
>;
export type XlsxResult =
  | {
      readonly ok: true;
      readonly table: readonly TableRow[];
      /** True when the workbook counts dates from 1904 (an old Mac Excel setting), not 1900. */
      readonly date1904: boolean;
    }
  | { readonly ok: false; readonly problem: XlsxProblem };

class Refusal extends Error {
  constructor(readonly problem: XlsxProblem) {
    super(problem);
  }
}

/** Deflate can make incompressible data a little larger; an entry bigger than this over its declared size is a lie. */
const compressedLimit = (size: number) => size + 64 + Math.ceil(size / 1000);

function guarded<T>(step: () => T): T {
  try {
    return step();
  } catch (error) {
    if (error instanceof ZipError) {
      throw new Refusal(error.failure === 'unsafe' ? 'unsafeFile' : 'unreadable');
    }
    throw error;
  }
}

/** Lists the entries without opening any of them, and refuses the file if the entries alone break a limit. */
function listEntries(bytes: Uint8Array, limits: XlsxLimits): readonly ZipEntry[] {
  const entries = guarded(() => readZipEntries(bytes, limits.entries));
  let total = 0;
  const seen = new Set<string>();
  for (const entry of entries) {
    total += entry.size;
    // Readers disagree about which of two entries with one name counts, and each one would be expanded.
    if (seen.has(entry.name)) throw new Refusal('unsafeFile');
    seen.add(entry.name);
    const ratio = entry.size / Math.max(entry.compressedSize, 1);
    if (
      entry.size > limits.partBytes ||
      total > limits.totalBytes ||
      // More stored than it says it holds: the declared size is a lie, whatever it is used for.
      entry.compressedSize > compressedLimit(entry.size) ||
      (entry.size > limits.ratioFloorBytes && ratio > limits.ratio)
    ) {
      throw new Refusal('unsafeFile');
    }
  }
  return entries;
}

const SMALL_PARTS: ReadonlySet<string> = new Set(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels']);
/** Read like a small part, but over the same cap it is skipped instead of refusing the file (see readXlsx). */
const STYLES_PART = 'xl/styles.xml';

function openParts(
  bytes: Uint8Array,
  entries: readonly ZipEntry[],
  names: ReadonlySet<string>,
  limits: XlsxLimits,
  alreadyOpened = 0,
): Record<string, string> {
  const wanted = entries.filter((entry) => names.has(entry.name));
  // Refused on the declared sizes alone, before any of it is expanded.
  let opened = alreadyOpened;
  for (const entry of wanted) {
    const cap = SMALL_PARTS.has(entry.name)
      ? Math.min(XLSX_SMALL_PART_MAX, limits.openedBytes)
      : limits.openedBytes;
    opened += entry.size;
    if (entry.size > cap || opened > limits.openedTotalBytes) throw new Refusal('unsafeFile');
  }
  const parts: Record<string, string> = {};
  for (const entry of wanted) {
    parts[entry.name] = strFromU8(guarded(() => readZipEntry(bytes, entry)));
  }
  return parts;
}

const declaredSize = (entries: readonly ZipEntry[], names: ReadonlySet<string>) =>
  entries.reduce((sum, entry) => (names.has(entry.name) ? sum + entry.size : sum), 0);

/** A cell's text: the raw text cut where it cannot matter, escapes decoded, then kept to one past the cell limit. */
const cellText = (raw: string) => {
  const decoded = decodeEscapedCodes(raw.slice(0, CELL_RAW_MAX));
  const kept = decoded.slice(0, CELL_KEEP);
  // A long text whose kept part is all blanks must not turn into a blank cell: its row would vanish without a word.
  return decoded.length > CELL_KEEP && kept.trim() === '' ? `${kept.slice(0, -1)}\ufffd` : kept;
};
/** Appends text unless there is already more than a cell can use (no quadratic growth on a text in many pieces). */
const append = (kept: string, text: string) => (kept.length >= CELL_RAW_MAX ? kept : kept + text);

function scan(xml: string, handlers: Parameters<typeof scanXml>[1]): void {
  try {
    scanXml(xml, handlers);
  } catch (error) {
    if (error instanceof XmlError)
      throw new Refusal(error.kind === 'unsafe' ? 'unsafeFile' : 'unreadable');
    throw error;
  }
}

const idAttribute = (attrs: Readonly<Record<string, string>>) =>
  Object.entries(attrs).find(([name]) => name === 'id' || name.endsWith(':id'))?.[1];

/** What the workbook says about its date system: 1904 is the old Mac setting, an absent or false flag is 1900. */
function dateSystem(workbook: string): boolean {
  let flag: string | undefined;
  let found = false;
  scan(workbook, {
    open: (name, attrs) => {
      // The first one is the workbook's own; an extension (<x15:workbookPr/>) later in the file looks the same without its prefix.
      if (name === 'workbookPr' && !found) {
        found = true;
        flag = attrs.date1904;
      }
    },
  });
  if (flag === undefined || flag === '0' || flag === 'false') return false;
  if (flag === '1' || flag === 'true') return true;
  // A value that is not a boolean: the dates cannot be read honestly, so the file is not guessed at.
  throw new Refusal('unreadable');
}

/** The path of the first sheet, by the workbook's own order. Without a relationships part, the conventional path. */
function firstSheetPath(workbook: string, rels: string | undefined): string {
  let relationId: string | undefined;
  scan(workbook, {
    open: (name, attrs) => {
      if (name === 'sheet' && relationId === undefined) relationId = idAttribute(attrs);
    },
  });
  if (relationId === undefined) throw new Refusal('unreadable');
  if (rels === undefined) return 'xl/worksheets/sheet1.xml';
  let target: string | undefined;
  scan(rels, {
    open: (name, attrs) => {
      if (name === 'Relationship' && attrs.Id === relationId) target = attrs.Target;
    },
  });
  if (target === undefined) throw new Refusal('unreadable');
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
}

function sharedStrings(xml: string | undefined): readonly string[] {
  if (xml === undefined) return [];
  const strings: string[] = [];
  let current = '';
  let inText = false;
  let phonetic = 0;
  scan(xml, {
    open: (name) => {
      if (name === 'si') current = '';
      else if (name === 'rPh') phonetic += 1;
      else if (name === 't' && phonetic === 0) inText = true;
    },
    text: (text) => {
      if (inText) current = append(current, text);
    },
    close: (name) => {
      if (name === 't') inText = false;
      else if (name === 'rPh') phonetic -= 1;
      else if (name === 'si') strings.push(cellText(current));
    },
  });
  return strings;
}

/**
 * Whether each cell style is a date format. A styles part that is missing, over its size cap (it is then not opened at
 * all) or not readable gives no date styles, so no number is read as a date: the server flags it and the owner sees the
 * row. A DOCTYPE or entity is refused like anywhere else.
 */
function dateStyles(xml: string | undefined): readonly boolean[] {
  if (xml === undefined) return [];
  try {
    return readDateStyles(xml);
  } catch (error) {
    if (error instanceof XmlError) {
      if (error.kind === 'unsafe') throw new Refusal('unsafeFile');
      return [];
    }
    throw error;
  }
}

/** The 0-based column of a cell reference such as `B7` (letters, then an optional row number), or null. */
function columnIndex(ref: string): number | null {
  let index = 0;
  let at = 0;
  while (at < ref.length) {
    const code = ref.charCodeAt(at);
    if (code < 65 || code > 90) break;
    index = index * 26 + (code - 64);
    at += 1;
  }
  if (at === 0 || at > 3) return null;
  for (let i = at; i < ref.length; i += 1) {
    const code = ref.charCodeAt(i);
    if (code < 48 || code > 57) return null;
  }
  return index - 1;
}

function sheetTable(
  xml: string,
  strings: readonly string[],
  dateStyle: readonly boolean[],
): readonly TableRow[] {
  const table: TableRow[] = [];
  let rowNumber = 0;
  let cells: string[] = [];
  let numeric: number[] = [];
  let dated: number[] = [];
  let column = -1;
  let type = '';
  let style: string | undefined;
  let value = '';
  let inline = '';
  let inValue = false;
  let inInline = 0;
  let inInlineText = false;
  let phonetic = 0;
  let inCell = false;
  const finishCell = () => {
    if (column >= COLUMN_MAX || column < 0) return;
    let text = cellText(value);
    if (type === 's') {
      const found = strings[Number(value)];
      if (!/^\d+$/.test(value) || found === undefined) throw new Refusal('unreadable');
      text = found;
    } else if (type === 'inlineStr') text = cellText(inline);
    else if (type === 'str') text = cellText(value);
    while (cells.length < column) cells.push('');
    cells[column] = text;
    if (type === '' || type === 'n') {
      numeric.push(column);
      // No style attribute is the first style. One that is not a whole number or is past the list is not a date.
      if (
        style === undefined
          ? dateStyle[0] === true
          : /^\d+$/.test(style) && dateStyle[Number(style)] === true
      ) {
        dated.push(column);
      }
    }
  };
  scan(xml, {
    open: (name, attrs) => {
      if (name === 'row') {
        const given = attrs.r === undefined ? rowNumber + 1 : Number(attrs.r);
        // Rows are in increasing order in every real file; a repeat or a step back would put an error on the wrong line.
        if (!Number.isInteger(given) || given < 1 || given > 1_048_576 || given <= rowNumber)
          throw new Refusal('unreadable');
        rowNumber = given;
        cells = [];
        numeric = [];
        dated = [];
        column = -1;
      } else if (name === 'c') {
        const at = attrs.r === undefined ? column + 1 : columnIndex(attrs.r);
        if (at === null) throw new Refusal('unreadable');
        column = at;
        type = attrs.t ?? '';
        style = attrs.s;
        value = '';
        inline = '';
        inCell = true;
      } else if (inCell && name === 'v') inValue = true;
      else if (inCell && name === 'is') inInline += 1;
      else if (inInline > 0 && name === 'rPh') phonetic += 1;
      else if (inInline > 0 && phonetic === 0 && name === 't') inInlineText = true;
    },
    text: (text) => {
      if (!inCell) return;
      if (inValue) value = append(value, text);
      else if (inInlineText) inline = append(inline, text);
    },
    close: (name) => {
      if (name === 'v') inValue = false;
      else if (name === 't') inInlineText = false;
      else if (name === 'is') inInline -= 1;
      else if (name === 'rPh') phonetic -= 1;
      else if (name === 'c') {
        finishCell();
        inCell = false;
      } else if (name === 'row') {
        if (cells.some((cell) => cell.trim() !== '')) {
          table.push({ row: rowNumber, cells, numeric, ...(dated.length > 0 ? { dated } : {}) });
          if (table.length > ROW_STOP) throw new Refusal('tooManyRows');
        }
      }
    },
  });
  return table;
}

/** Reads the first sheet of an .xlsx into a table, or says why the file cannot be used. */
export function readXlsx(bytes: Uint8Array, limits: XlsxLimits = XLSX_LIMITS): XlsxResult {
  try {
    const entries = listEntries(bytes, limits);
    const names = new Set(entries.map((entry) => entry.name));
    if (!names.has('xl/workbook.xml') || names.has('xl/vbaProject.bin')) {
      throw new Refusal('unsupportedType');
    }
    const styles = entries.find((entry) => entry.name === STYLES_PART);
    const first = new Set([
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/sharedStrings.xml',
      // Over its cap the styles part is not opened: the file is not refused, no number is read as a date.
      ...(styles !== undefined && styles.size <= XLSX_SMALL_PART_MAX ? [STYLES_PART] : []),
    ]);
    const parts = openParts(bytes, entries, first, limits);
    const workbook = parts['xl/workbook.xml'] as string;
    const date1904 = dateSystem(workbook);
    const path = firstSheetPath(workbook, parts['xl/_rels/workbook.xml.rels']);
    if (!names.has(path)) throw new Refusal('unreadable');
    const opened = declaredSize(entries, first);
    const sheet = openParts(bytes, entries, new Set([path]), limits, opened)[path];
    if (sheet === undefined) throw new Refusal('unreadable');
    const table = sheetTable(
      sheet,
      sharedStrings(parts['xl/sharedStrings.xml']),
      dateStyles(parts[STYLES_PART]),
    );
    return table.length === 0 ? { ok: false, problem: 'empty' } : { ok: true, table, date1904 };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, problem: error.problem };
    return { ok: false, problem: 'unreadable' };
  }
}
