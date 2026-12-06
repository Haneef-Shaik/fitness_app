import { GYM_IMPORT_BYTES_MAX, GYM_IMPORT_ROW_MAX } from '@fitlog/domain';
import { isBlank, rowsFromTable, type TableResult, type TableRow } from './table';

export type { CsvProblem, ImportRowInput, ReadProblem, RowIssue, TableRow } from './table';
export type CsvResult = TableResult;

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

export type Delimiter = ',' | ';' | '\t';
const DELIMITERS: readonly Delimiter[] = [',', ';', '\t'];

/**
 * Which character separates the cells. Spreadsheet programs use a semicolon where the decimal mark is a comma, and
 * "Save as text" gives tabs. The header line decides (it has no amounts in it); a quoted comma does not count.
 */
export function sniffDelimiter(text: string): Delimiter {
  const counts = new Map<Delimiter, number>(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i += 1) {
    const char = text[i] as string;
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) {
      if (DELIMITERS.some((d) => (counts.get(d) as number) > 0)) break;
    } else if (!quoted && (DELIMITERS as readonly string[]).includes(char)) {
      counts.set(char as Delimiter, (counts.get(char as Delimiter) as number) + 1);
    }
  }
  let best: Delimiter = ',';
  for (const d of DELIMITERS)
    if ((counts.get(d) as number) > (counts.get(best) as number)) best = d;
  return best;
}

/**
 * Reads the records one at a time and hands each to `keep` with its row number (counting every line, blank or not).
 * `keep` returns false to stop reading. Throws CsvQuoteError for a quote that never closes.
 */
function readRecords(
  input: string,
  delimiter: Delimiter,
  keep: (cells: string[], row: number) => boolean,
): void {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  let row = 0;
  let stopped = false;
  const emit = (cells: string[]) => {
    row += 1;
    if (!keep(cells, row)) stopped = true;
  };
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
    } else if (char === delimiter) {
      record.push(field);
      field = '';
      started = true;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      record.push(field);
      emit(record);
      if (stopped) return;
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
    emit(record);
  }
}

/** Splits CSV text into records of fields. Throws CsvQuoteError for a quote that never closes. */
export function parseCsv(input: string, delimiter: Delimiter = ','): string[][] {
  const records: string[][] = [];
  readRecords(input, delimiter, (cells) => {
    records.push(cells);
    return true;
  });
  return records;
}

/**
 * The non-blank records with their row numbers in the file. A header and one row more than an import can hold are
 * enough to decide, so reading stops there: a file padded with a million empty lines costs nothing.
 */
export function parseCsvRows(input: string, delimiter: Delimiter = ','): TableRow[] {
  const rows: TableRow[] = [];
  readRecords(input, delimiter, (cells, row) => {
    if (isBlank(cells)) return true;
    rows.push({ row, cells });
    return rows.length < GYM_IMPORT_ROW_MAX + 2;
  });
  return rows;
}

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

/** Reads CSV text (a loaded file or a pasted one) into import rows, or says why it cannot be sent. */
export function rowsFromCsv(text: string): CsvResult {
  // A character is at most 3 UTF-8 bytes (4 for a pair), so a short enough text cannot be over the limit.
  if (text.length * 4 > GYM_IMPORT_BYTES_MAX && utf8Length(text) > GYM_IMPORT_BYTES_MAX) {
    return { ok: false, problem: 'tooLarge' };
  }
  if (text.trim() === '') return { ok: false, problem: 'empty' };
  let table: TableRow[];
  try {
    table = parseCsvRows(text, sniffDelimiter(text));
  } catch {
    return { ok: false, problem: 'badQuote' };
  }
  return rowsFromTable(table);
}
