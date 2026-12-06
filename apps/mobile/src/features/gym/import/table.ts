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

/**
 * One row of the file. `numeric` lists the cells that the file itself stored as numbers (an .xlsx knows), and `dated`
 * the numeric ones whose cell format is a date format. A number that is not in `dated` is never read as a date.
 */
export interface TableRow {
  readonly row: number;
  readonly cells: readonly string[];
  readonly numeric?: readonly number[];
  readonly dated?: readonly number[];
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

/** The last day Excel can show (9999-12-31) in the 1900 system; the 1904 system counts 1,462 days fewer. */
const MAX_SERIAL_1900 = 2958465;
const DAYS_BETWEEN_SYSTEMS = 1462;
const DAY_MS = 86_400_000;

/**
 * A spreadsheet date serial as YYYY-MM-DD, or null when it is not a day. The 1900 system has a day that never existed
 * (serial 60, "29 February 1900", a bug Excel keeps from Lotus 1-2-3): serials 1 to 59 count from 31 Dec 1899, 61 and
 * later from 30 Dec 1899, 60 and 0 are not dates. The 1904 system (an old Mac setting, `date1904` in the workbook)
 * counts from 1 Jan 1904 with no such day.
 */
export function excelSerialToIso(serial: number, date1904 = false): string | null {
  if (!Number.isFinite(serial)) return null;
  const whole = Math.floor(serial);
  let epoch: number;
  if (date1904) {
    if (whole < 0 || whole > MAX_SERIAL_1900 - DAYS_BETWEEN_SYSTEMS) return null;
    epoch = Date.UTC(1904, 0, 1);
  } else if (whole >= 61 && whole <= MAX_SERIAL_1900) epoch = Date.UTC(1899, 11, 30);
  else if (whole >= 1 && whole <= 59) epoch = Date.UTC(1899, 11, 31);
  else return null;
  const date = new Date(epoch + whole * DAY_MS);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const EXPONENT_NUMBER = /^\d+(\.\d+)?[eE][+-]?\d+$/;
/** Digits, one dot, one or two digits: a number written with decimals (9876543210.0), never a phone grouped with a dot. */
const DECIMAL_NUMBER = /^\d+\.\d{1,2}$/;

/** A phone that a spreadsheet stored as a rounded number (9.87654E+09), so the real digits are gone. */
function isRoundedNumber(text: string, storedAsNumber: boolean): boolean {
  const value = text.trim();
  return (
    EXPONENT_NUMBER.test(value) ||
    DECIMAL_NUMBER.test(value) ||
    (storedAsNumber && value.includes('.'))
  );
}

/** A number in a date column is a day only if it is plausibly one: a year typed as a number is not 1905. */
const FIRST_PLAUSIBLE_YEAR = 1950;
const LAST_PLAUSIBLE_YEAR = 2100;

function dateCell(text: string, date1904: boolean): string {
  const iso = text.trim() === '' ? null : excelSerialToIso(Number(text), date1904);
  const year = iso === null ? 0 : Number(iso.slice(0, 4));
  return iso !== null && year >= FIRST_PLAUSIBLE_YEAR && year <= LAST_PLAUSIBLE_YEAR ? iso : text;
}

type PhoneProblem = 'PHONE_TOO_SHORT' | 'PHONE_TOO_LONG' | 'PHONE_BAD_START' | 'PHONE_NOT_DIGITS';

const PHONE_SEPARATORS = /[\s\u00a0().-]/g;
const MOBILE_START = /^[6-9]/;

/**
 * Reshapes a phone only where that cannot be mistaken: spaces, dots, dashes and brackets are dropped, and a +91, 91 or
 * 0 in front of a 10-digit Indian mobile number is removed. Anything else is not guessed at: it is said what is wrong.
 * The server still validates the result; this only brings a number that people write many ways to the one it accepts.
 */
export function normalisePhone(
  text: string,
): { readonly phone: string } | { readonly problem: PhoneProblem } {
  // A number the server already accepts as written is passed on as written.
  if (/^(\+91)?[6-9]\d{9}$/.test(text.trim())) return { phone: text.trim() };
  const cleaned = text.replace(PHONE_SEPARATORS, '');
  if (cleaned === '') return { phone: '' };
  const plus = cleaned.startsWith('+');
  const digits = plus ? cleaned.slice(1) : cleaned;
  if (!/^\d*$/.test(digits)) return { problem: 'PHONE_NOT_DIGITS' };
  let local = digits;
  if (digits.length === 12 && digits.startsWith('91')) local = digits.slice(2);
  // A plus says "country code follows", so only 91 may follow it; a 0 or 0091 in front is the other way of writing it.
  else if (!plus && digits.length === 11 && digits.startsWith('0')) local = digits.slice(1);
  else if (!plus && digits.length === 14 && digits.startsWith('0091')) local = digits.slice(4);
  // +9876543210: ten digits after a plus are a country code and a short number, not an Indian mobile number.
  if (plus && local === digits && digits.length === 10) return { problem: 'PHONE_TOO_SHORT' };
  if (local.length === 10)
    return MOBILE_START.test(local) ? { phone: local } : { problem: 'PHONE_BAD_START' };
  return { problem: digits.length < 10 ? 'PHONE_TOO_SHORT' : 'PHONE_TOO_LONG' };
}

export interface TableOptions {
  /** The workbook counts dates from 1904 (an .xlsx says so); a CSV has no numeric dates. */
  readonly date1904?: boolean;
}

/** Turns a table into import rows, or says why it cannot be sent. */
export function rowsFromTable(table: readonly TableRow[], options: TableOptions = {}): TableResult {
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
    const dated = new Set(record.dated);
    const cells: Partial<Record<Column, string>> = {};
    columns.forEach((column, i) => {
      if (!KNOWN.has(column)) return;
      const text = (record.cells[i] ?? '').trim();
      if (column === 'phone') {
        const phone = isRoundedNumber(text, numeric.has(i))
          ? ({ problem: PHONE_STORED_AS_NUMBER } as const)
          : normalisePhone(text);
        if ('problem' in phone) {
          issues.push({ row: record.row, code: phone.problem });
          cells.phone = '';
        } else cells.phone = phone.phone;
      } else if (DATE_COLUMNS.has(column) && numeric.has(i) && dated.has(i)) {
        // Only a number whose cell is formatted as a date is a serial. A plain number is passed on as written, so the
        // server flags it and the owner sees the row: it is never silently turned into a day.
        cells[column as Column] = dateCell(text, options.date1904 === true);
      } else cells[column as Column] = text;
    });
    rows.push({ row: record.row, ...cells });
  }
  if (rows.length === 0) return { ok: false, problem: 'empty' };
  return { ok: true, rows, ignoredColumns, issues };
}
