import { GYM_IMPORT_BYTES_MAX } from '@fitlog/domain';
import { rowsFromCsv, type CsvResult } from './csv';
import { decodeText, sniffContainer } from './file-decode';
import { rowsFromTable } from './table';
import { readXlsx } from './xlsx';

/**
 * The file the owner picked, as bytes, to import rows. Everything that can be wrong with a file is decided here, on
 * the phone, before anything is sent: its type (by what is inside it first, by its name second), its size, its
 * encoding and its shape. The bytes are not kept, uploaded or logged by this module.
 */

// Types the member import cannot read. The owner is told to save as .xlsx or CSV.
const UNSUPPORTED_EXTENSIONS = new Set([
  'xls',
  'xlsm',
  'xlsb',
  'ods',
  'numbers',
  'pdf',
  'doc',
  'docx',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'heic',
  'webp',
  'zip',
]);

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
};

/** True for a file name whose type the import cannot read, so the file need not be opened at all. */
export const hasUnsupportedName = (name: string): boolean =>
  UNSUPPORTED_EXTENSIONS.has(extensionOf(name));

/** Reads the bytes of a picked file (a CSV or an .xlsx) into import rows, or says why they cannot be used. */
export function readImportBytes(bytes: Uint8Array, name: string): CsvResult {
  if (hasUnsupportedName(name)) return { ok: false, problem: 'unsupportedType' };
  if (bytes.length === 0) return { ok: false, problem: 'empty' };
  if (bytes.length > GYM_IMPORT_BYTES_MAX) return { ok: false, problem: 'tooLarge' };
  const container = sniffContainer(bytes);
  if (container === 'zip') {
    const sheet = readXlsx(bytes);
    return sheet.ok
      ? rowsFromTable(sheet.table, { date1904: sheet.date1904 })
      : { ok: false, problem: sheet.problem };
  }
  if (container !== null) return { ok: false, problem: 'unsupportedType' };
  const decoded = decodeText(bytes);
  return decoded.ok ? rowsFromCsv(decoded.text) : { ok: false, problem: decoded.problem };
}
