import { GYM_IMPORT_BYTES_MAX, GYM_IMPORT_CELL_MAX, type ImportTable } from '@fitlog/domain';
import { parseCsvRows, sniffDelimiter } from '@/features/gym/import/csv';
import { decodeText, sniffContainer } from '@/features/gym/import/file-decode';
import { hasUnsupportedName } from '@/features/gym/import/read-import-file';
import {
  excelSerialToIso,
  isBlank,
  type ReadProblem,
  type TableRow,
} from '@/features/gym/import/table';
import { readXlsx } from '@/features/gym/import/xlsx';

/**
 * AP-5: the picked history file, as bytes, into a table of text cells. It decides type, size, encoding and shape with
 * the same decoders as the gym's member import; what the columns mean is the domain's (imports.ts).
 */
export type HistoryFile =
  | { readonly ok: true; readonly table: ImportTable }
  | { readonly ok: false; readonly problem: ReadProblem };

const SECONDS_PER_DAY = 86_400;
const two = (n: number) => String(n).padStart(2, '0');

const clock = (seconds: number, hourDigits = 1) =>
  `${String(Math.floor(seconds / 3600)).padStart(hourDigits, '0')}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;

/** A date-formatted cell as the text a CSV export would hold: a date, a date and time, or (below one day) a duration. */
function datedText(serial: number, date1904: boolean): string | null {
  const total = Math.round(serial * SECONDS_PER_DAY);
  if (total >= 0 && total < SECONDS_PER_DAY) return clock(total);
  const date = excelSerialToIso(Math.floor(total / SECONDS_PER_DAY), date1904);
  if (!date) return null;
  const time = total % SECONDS_PER_DAY;
  return time === 0 ? date : `${date} ${clock(time, 2)}`;
}

/** A spreadsheet keeps numbers in its own notation (1.5E2); the parser reads them as a person writes them. */
function spreadsheetCells(row: TableRow, date1904: boolean, clocks: ReadonlySet<number>): string[] {
  const numeric = new Set(row.numeric ?? []);
  const dated = new Set(row.dated ?? []);
  return Array.from({ length: row.cells.length }, (_, i) => {
    const text = row.cells[i] ?? '';
    const value = Number(text);
    if (!numeric.has(i) || text === '' || !Number.isFinite(value)) return text;
    // A time format is not a date format, so FitNotes' `Time` column is known by its name.
    const timed = dated.has(i) || (clocks.has(i) && value > 0 && value < 1);
    return (timed ? datedText(value, date1904) : null) ?? String(value);
  });
}

function rowsOfSheet(table: readonly TableRow[], date1904: boolean): ImportTable {
  const header = table[0]?.cells ?? [];
  const clocks = new Set(header.flatMap((c, i) => (c.trim().toLowerCase() === 'time' ? [i] : [])));
  return table.map((r) => ({ row: r.row, cells: spreadsheetCells(r, date1904, clocks) }));
}

function rowsOfText(text: string): HistoryFile {
  let table: TableRow[];
  try {
    table = parseCsvRows(text, sniffDelimiter(text));
  } catch {
    return { ok: false, problem: 'badQuote' };
  }
  return table.some((r) => !isBlank(r.cells))
    ? { ok: true, table: table.map(({ row, cells }) => ({ row, cells })) }
    : { ok: false, problem: 'empty' };
}

export function readHistoryBytes(bytes: Uint8Array, name: string): HistoryFile {
  if (hasUnsupportedName(name)) return { ok: false, problem: 'unsupportedType' };
  if (bytes.length === 0) return { ok: false, problem: 'empty' };
  if (bytes.length > GYM_IMPORT_BYTES_MAX) return { ok: false, problem: 'tooLarge' };
  const container = sniffContainer(bytes);
  if (container === 'zip') {
    const sheet = readXlsx(bytes);
    if (!sheet.ok) return { ok: false, problem: sheet.problem };
    // The spreadsheet reader keeps one character past this limit; a note cut there must not be saved as whole.
    if (sheet.table.some((r) => r.cells.some((c) => (c ?? '').length > GYM_IMPORT_CELL_MAX)))
      return { ok: false, problem: 'cellTooLong' };
    return { ok: true, table: rowsOfSheet(sheet.table, sheet.date1904) };
  }
  if (container !== null) return { ok: false, problem: 'unsupportedType' };
  const decoded = decodeText(bytes);
  return decoded.ok ? rowsOfText(decoded.text) : { ok: false, problem: decoded.problem };
}
