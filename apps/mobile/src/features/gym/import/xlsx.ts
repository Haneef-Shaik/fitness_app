import { strFromU8, unzipSync } from 'fflate';
import { GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import type { ReadProblem, TableRow } from './table';
import { XmlError, decodeEscapedCodes, scanXml } from './xml-scan';

/**
 * Reads the first sheet of an .xlsx file into a table (PRD 12.3). An .xlsx is a zip of XML, so the file is checked
 * before and while it is opened: how many entries, how large each part and all parts together may be, and how much a
 * part may expand. A file that breaks a limit is refused before a byte of it is decompressed. Only the parts needed
 * are opened, and no DTD or entity is ever expanded.
 */

export const XLSX_ENTRY_MAX = 500;
export const XLSX_PART_MAX = 32 * 1024 * 1024;
export const XLSX_TOTAL_MAX = 96 * 1024 * 1024;
/** A part of at most this size may compress as much as it likes; above it, the ratio below applies. */
export const XLSX_RATIO_FLOOR = 64 * 1024;
export const XLSX_RATIO_MAX = 200;
const COLUMN_MAX = 256;
/** Past this many non-empty rows the sheet cannot be an import, so the rest is not read. */
const ROW_STOP = GYM_IMPORT_ROW_MAX + 1000;

export interface XlsxLimits {
  readonly entries: number;
  readonly partBytes: number;
  readonly totalBytes: number;
  readonly ratio: number;
  readonly ratioFloorBytes: number;
}

export const XLSX_LIMITS: XlsxLimits = {
  entries: XLSX_ENTRY_MAX,
  partBytes: XLSX_PART_MAX,
  totalBytes: XLSX_TOTAL_MAX,
  ratio: XLSX_RATIO_MAX,
  ratioFloorBytes: XLSX_RATIO_FLOOR,
};

export type XlsxProblem = Extract<
  ReadProblem,
  'unsafeFile' | 'unreadable' | 'unsupportedType' | 'empty' | 'tooManyRows'
>;
export type XlsxResult =
  | { readonly ok: true; readonly table: readonly TableRow[] }
  | { readonly ok: false; readonly problem: XlsxProblem };

class Refusal extends Error {
  constructor(readonly problem: XlsxProblem) {
    super(problem);
  }
}

interface Entry {
  readonly name: string;
  readonly size: number;
  readonly originalSize: number;
}

/** Lists the entries without opening any of them, and refuses the file if the entries alone break a limit. */
function listEntries(bytes: Uint8Array, limits: XlsxLimits): readonly Entry[] {
  const entries: Entry[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        entries.push({ name: file.name, size: file.size, originalSize: file.originalSize });
        // Stop reading the central directory as soon as there are too many entries.
        if (entries.length > limits.entries) throw new Refusal('unsafeFile');
        return false;
      },
    });
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal('unreadable');
  }
  let total = 0;
  for (const entry of entries) {
    total += entry.originalSize;
    const ratio = entry.originalSize / Math.max(entry.size, 1);
    if (
      entry.originalSize > limits.partBytes ||
      total > limits.totalBytes ||
      (entry.originalSize > limits.ratioFloorBytes && ratio > limits.ratio)
    ) {
      throw new Refusal('unsafeFile');
    }
  }
  return entries;
}

function openParts(bytes: Uint8Array, names: ReadonlySet<string>): Record<string, string> {
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(bytes, { filter: (file) => names.has(file.name) });
  } catch {
    throw new Refusal('unreadable');
  }
  return Object.fromEntries(Object.entries(parts).map(([name, data]) => [name, strFromU8(data)]));
}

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
      if (inText) current += text;
    },
    close: (name) => {
      if (name === 't') inText = false;
      else if (name === 'rPh') phonetic -= 1;
      else if (name === 'si') strings.push(decodeEscapedCodes(current));
    },
  });
  return strings;
}

function columnIndex(ref: string): number | null {
  const match = /^([A-Z]{1,3})\d*$/.exec(ref);
  if (!match) return null;
  let index = 0;
  for (const letter of match[1] as string) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function sheetTable(xml: string, strings: readonly string[]): readonly TableRow[] {
  const table: TableRow[] = [];
  let rowNumber = 0;
  let cells: string[] = [];
  let numeric: number[] = [];
  let column = -1;
  let type = '';
  let value = '';
  let inline = '';
  let inValue = false;
  let inInline = 0;
  let inInlineText = false;
  let phonetic = 0;
  let inCell = false;
  const finishCell = () => {
    if (column >= COLUMN_MAX || column < 0) return;
    let text = value;
    if (type === 's') {
      const found = strings[Number(value)];
      if (!/^\d+$/.test(value) || found === undefined) throw new Refusal('unreadable');
      text = found;
    } else if (type === 'inlineStr') text = decodeEscapedCodes(inline);
    else if (type === 'str') text = decodeEscapedCodes(value);
    while (cells.length < column) cells.push('');
    cells[column] = text;
    if (type === '' || type === 'n') numeric.push(column);
  };
  scan(xml, {
    open: (name, attrs) => {
      if (name === 'row') {
        const given = attrs.r === undefined ? rowNumber + 1 : Number(attrs.r);
        if (!Number.isInteger(given) || given < 1 || given > 1_048_576)
          throw new Refusal('unreadable');
        rowNumber = given;
        cells = [];
        numeric = [];
        column = -1;
      } else if (name === 'c') {
        const at = attrs.r === undefined ? column + 1 : columnIndex(attrs.r);
        if (at === null) throw new Refusal('unreadable');
        column = at;
        type = attrs.t ?? '';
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
      if (inValue) value += text;
      else if (inInlineText) inline += text;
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
          table.push({ row: rowNumber, cells, numeric });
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
    const parts = openParts(
      bytes,
      new Set(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml']),
    );
    const path = firstSheetPath(
      parts['xl/workbook.xml'] as string,
      parts['xl/_rels/workbook.xml.rels'],
    );
    if (!names.has(path)) throw new Refusal('unreadable');
    const sheet = openParts(bytes, new Set([path]))[path];
    if (sheet === undefined) throw new Refusal('unreadable');
    const table = sheetTable(sheet, sharedStrings(parts['xl/sharedStrings.xml']));
    return table.length === 0 ? { ok: false, problem: 'empty' } : { ok: true, table };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, problem: error.problem };
    return { ok: false, problem: 'unreadable' };
  }
}
