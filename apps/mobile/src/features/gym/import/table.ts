import { GYM_IMPORT_CELL_MAX, GYM_IMPORT_COLUMNS, GYM_IMPORT_ROW_MAX } from '@fitlog/domain';

/**
 * The step every file format shares: a table of cells (from a CSV or from the first sheet of an .xlsx) becomes import
 * rows. It keeps the row numbers of the person's own file, enforces the contract's limits before anything is sent, and
 * never lets a number that a spreadsheet rounded stand in for a phone number. The server validates every cell again.
 */

export type CsvProblem =
  | 'empty'
  | 'noNameColumn'
  | 'tooManyRows'
  | 'tooLarge'
  | 'cellTooLong'
  | 'ragged'
  | 'badQuote'
  | 'duplicateColumn';

/** Everything that can stop a file before it is sent: the table problems above and the ways a file itself is wrong. */
export type ReadProblem =
  | CsvProblem
  | 'binary'
  | 'unreadable'
  | 'unsupportedType'
  | 'unsafeFile'
  | 'missing';

export type ImportRowInput = { readonly row: number } & Partial<
  Record<(typeof GYM_IMPORT_COLUMNS)[number], string>
>;

/** One row of the file. `numeric` lists the cells that the file itself stored as numbers (an .xlsx knows). */
export interface TableRow {
  readonly row: number;
  readonly cells: readonly string[];
  readonly numeric?: readonly number[];
}

/** A problem the phone found in one row, shown beside the server's own findings for that row. */
export interface RowIssue {
  readonly row: number;
  readonly code: string;
}

export const PHONE_STORED_AS_NUMBER = 'PHONE_STORED_AS_NUMBER';

export type TableResult =
  | {
      readonly ok: true;
      readonly rows: readonly ImportRowInput[];
      readonly ignoredColumns: readonly string[];
      readonly issues: readonly RowIssue[];
    }
  | { readonly ok: false; readonly problem: ReadProblem; readonly row?: number };

type Column = (typeof GYM_IMPORT_COLUMNS)[number];
const KNOWN = new Set<string>(GYM_IMPORT_COLUMNS);
const DATE_COLUMNS = new Set<string>(['joined_on', 'starts_on', 'ends_on']);

export const normaliseHeader = (cell: string) =>
  cell
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

export const isBlank = (cells: readonly string[]) => cells.every((cell) => cell.trim() === '');

const MAX_SERIAL = 2958465;

/** A spreadsheet date serial as YYYY-MM-DD. The serials Excel shows for a day that never existed (before 61) are not dates. */
export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 61 || serial >= MAX_SERIAL + 1) return null;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const EXPONENT_NUMBER = /^\d+(\.\d+)?[eE][+-]?\d+$/;

/** A phone that a spreadsheet stored as a rounded number (9.87654E+09), so the real digits are gone. */
function isRoundedNumber(text: string, storedAsNumber: boolean): boolean {
  const value = text.trim();
  return EXPONENT_NUMBER.test(value) || (storedAsNumber && value.includes('.'));
}

function dateCell(text: string): string {
  const serial = Number(text);
  const iso = text.trim() === '' ? null : excelSerialToIso(serial);
  return iso ?? text;
}

/** Turns a table into import rows, or says why it cannot be sent. */
export function rowsFromTable(table: readonly TableRow[]): TableResult {
  const headerAt = table.findIndex((r) => !isBlank(r.cells));
  const headerRow = table[headerAt];
  if (!headerRow) return { ok: false, problem: 'empty' };
  const header = headerRow.cells;
  const columns = header.map(normaliseHeader);
  const named = columns.filter((c) => c !== '');
  if (new Set(named).size !== named.length) return { ok: false, problem: 'duplicateColumn' };
  if (!columns.includes('name')) return { ok: false, problem: 'noNameColumn' };
  const ignoredColumns = header
    .filter((cell, i) => cell.trim() !== '' && !KNOWN.has(columns[i] as string))
    .map((c) => c.trim());

  const rows: ImportRowInput[] = [];
  const issues: RowIssue[] = [];
  for (const record of table.slice(headerAt + 1)) {
    if (isBlank(record.cells)) continue;
    if (record.cells.slice(header.length).some((cell) => cell.trim() !== '')) {
      return { ok: false, problem: 'ragged', row: record.row };
    }
    if (record.cells.some((cell) => cell.length > GYM_IMPORT_CELL_MAX)) {
      return { ok: false, problem: 'cellTooLong', row: record.row };
    }
    if (rows.length >= GYM_IMPORT_ROW_MAX) return { ok: false, problem: 'tooManyRows' };
    const numeric = new Set(record.numeric);
    const cells: Partial<Record<Column, string>> = {};
    columns.forEach((column, i) => {
      if (!KNOWN.has(column)) return;
      const text = (record.cells[i] ?? '').trim();
      if (column === 'phone' && isRoundedNumber(text, numeric.has(i))) {
        issues.push({ row: record.row, code: PHONE_STORED_AS_NUMBER });
        cells.phone = '';
      } else if (DATE_COLUMNS.has(column) && numeric.has(i)) {
        cells[column as Column] = dateCell(text);
      } else cells[column as Column] = text;
    });
    rows.push({ row: record.row, ...cells });
  }
  if (rows.length === 0) return { ok: false, problem: 'empty' };
  return { ok: true, rows, ignoredColumns, issues };
}
