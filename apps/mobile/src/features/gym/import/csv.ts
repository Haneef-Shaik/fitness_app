import {
  GYM_IMPORT_BYTES_MAX,
  GYM_IMPORT_CELL_MAX,
  GYM_IMPORT_COLUMNS,
  GYM_IMPORT_ROW_MAX,
} from '@fitlog/domain';

/**
 * A small RFC 4180 reader for the member import (PRD 12.3). The file is read on the phone and sent as rows;
 * the server validates every cell again and is the authority. This only enforces the contract's size limits
 * before anything is sent, and keeps spreadsheet row numbers so a row error points at the person's own file.
 */

export class CsvQuoteError extends Error {
  constructor() {
    super('A quote in the file is not closed');
  }
}

/** Splits CSV text into records of fields. Throws CsvQuoteError for a quote that never closes. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  let started = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] as string;
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
      continue;
    }
    if (char === '"' && field === '') {
      quoted = true;
      started = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
      started = true;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
      started = false;
    } else {
      field += char;
      started = true;
    }
  }
  if (quoted) throw new CsvQuoteError();
  if (started || field !== '') {
    record.push(field);
    records.push(record);
  }
  return records;
}

export type CsvProblem =
  | 'empty'
  | 'noNameColumn'
  | 'tooManyRows'
  | 'tooLarge'
  | 'cellTooLong'
  | 'ragged'
  | 'badQuote'
  | 'duplicateColumn';

export type ImportRowInput = { readonly row: number } & Partial<
  Record<(typeof GYM_IMPORT_COLUMNS)[number], string>
>;

export type CsvResult =
  | {
      readonly ok: true;
      readonly rows: readonly ImportRowInput[];
      readonly ignoredColumns: readonly string[];
    }
  | { readonly ok: false; readonly problem: CsvProblem; readonly row?: number };

const KNOWN = new Set<string>(GYM_IMPORT_COLUMNS);
const normaliseHeader = (cell: string) =>
  cell
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

const isBlank = (record: readonly string[]) => record.every((cell) => cell.trim() === '');

/** Reads a pasted or loaded CSV into import rows, or says why it cannot be sent. */
export function rowsFromCsv(text: string): CsvResult {
  // A character is at most 3 UTF-8 bytes (4 for a pair), so a short enough text cannot be over the limit.
  if (text.length * 4 > GYM_IMPORT_BYTES_MAX && utf8Length(text) > GYM_IMPORT_BYTES_MAX) {
    return { ok: false, problem: 'tooLarge' };
  }
  if (text.trim() === '') return { ok: false, problem: 'empty' };
  let records: string[][];
  try {
    records = parseCsv(text);
  } catch {
    return { ok: false, problem: 'badQuote' };
  }
  const header = records[0];
  if (!header) return { ok: false, problem: 'empty' };
  const columns = header.map(normaliseHeader);
  if (new Set(columns.filter((c) => c !== '')).size !== columns.filter((c) => c !== '').length) {
    return { ok: false, problem: 'duplicateColumn' };
  }
  if (!columns.includes('name')) return { ok: false, problem: 'noNameColumn' };
  const ignoredColumns = header
    .filter((_, i) => !KNOWN.has(columns[i] as string))
    .map((c) => c.trim());

  const rows: ImportRowInput[] = [];
  for (let index = 1; index < records.length; index += 1) {
    const record = records[index] as string[];
    if (isBlank(record)) continue;
    const row = index + 1;
    if (record.length > header.length) return { ok: false, problem: 'ragged', row };
    if (record.some((cell) => cell.length > GYM_IMPORT_CELL_MAX)) {
      return { ok: false, problem: 'cellTooLong', row };
    }
    if (rows.length >= GYM_IMPORT_ROW_MAX) return { ok: false, problem: 'tooManyRows' };
    const cells: Record<string, string> = {};
    columns.forEach((column, i) => {
      if (KNOWN.has(column)) cells[column] = (record[i] ?? '').trim();
    });
    rows.push({ row, ...cells });
  }
  if (rows.length === 0) return { ok: false, problem: 'empty' };
  return { ok: true, rows, ignoredColumns };
}
