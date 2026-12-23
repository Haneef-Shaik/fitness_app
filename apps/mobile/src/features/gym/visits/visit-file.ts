import { GYM_IMPORT_BYTES_MAX, instantAtLocalTime, VISIT_RULES } from '@fitlog/domain';
import { parseCsvRows, sniffDelimiter } from '../import/csv';
import { decodeText, sniffContainer } from '../import/file-decode';
import { hasUnsupportedName } from '../import/read-import-file';
import { normaliseHeader } from '../import/table';

/**
 * O-13: reads a door or fingerprint device's CSV into visit rows on the phone, before anything is sent. The server checks every
 * cell again (G19.api), so this only has to keep a bad file from leaving the phone and keep the file's own row numbers for the
 * report. A spreadsheet is not read: it keeps only the day, and a visit needs the time. A file with a coordinate column never
 * leaves the phone (PRD 15.1).
 */

export type VisitFileProblem =
  | 'unsupportedType'
  | 'tooLarge'
  | 'empty'
  | 'unreadable'
  | 'missingColumns'
  | 'tooManyRows'
  | 'coordinates';

export interface VisitFileRow {
  /** The row number in the person's own file (the header is row 1). */
  readonly file: number;
  readonly row: {
    readonly externalEventId: string;
    readonly memberNumber: number;
    readonly occurredAt: string;
  };
}
export interface VisitFileIssue {
  readonly file: number;
}
export type VisitFileResult =
  | {
      readonly ok: true;
      readonly rows: readonly VisitFileRow[];
      readonly issues: readonly VisitFileIssue[];
    }
  | { readonly ok: false; readonly problem: VisitFileProblem };

const NAMES = {
  externalEventId: ['externaleventid', 'eventid', 'event', 'recordid', 'id', 'logid'],
  memberNumber: ['membernumber', 'memberno', 'member', 'memberid', 'number', 'userid'],
  occurredAt: ['occurredat', 'time', 'timestamp', 'datetime', 'checkintime', 'punchtime', 'date'],
} as const;
const COORDINATE = /lat|lng|lon|coord|gps|geo|position|location/;
const EVENT_ID = /^[A-Za-z0-9._:-]{1,100}$/;
const MEMBER_NUMBER = /^[1-9][0-9]{0,8}$/;
const WITH_ZONE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;
const LOCAL = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

const key = (cell: string) => normaliseHeader(cell).replace(/[^a-z0-9]/g, '');

/** An instant as ISO text, or null: a zone is taken as given, no zone is the gym's own clock. */
function instantOf(text: string, zone: string): string | null {
  const cell = text.trim();
  if (WITH_ZONE.test(cell)) {
    const normal = cell.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    const ms = Date.parse(normal);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  const local = LOCAL.exec(cell);
  if (!local) return null;
  try {
    const base = instantAtLocalTime(local[1]!, zone, Number(local[2]), Number(local[3]));
    return new Date(Date.parse(base) + Number(local[4] ?? 0) * 1000).toISOString();
  } catch {
    return null;
  }
}

export function visitRowsFromBytes(bytes: Uint8Array, name: string, zone: string): VisitFileResult {
  if (hasUnsupportedName(name) || /\.xlsx$/i.test(name))
    return { ok: false, problem: 'unsupportedType' };
  if (bytes.length === 0) return { ok: false, problem: 'empty' };
  if (bytes.length > GYM_IMPORT_BYTES_MAX) return { ok: false, problem: 'tooLarge' };
  if (sniffContainer(bytes) !== null) return { ok: false, problem: 'unsupportedType' };
  const decoded = decodeText(bytes);
  if (!decoded.ok)
    return { ok: false, problem: decoded.problem === 'empty' ? 'empty' : 'unreadable' };
  let table;
  try {
    table = parseCsvRows(decoded.text, sniffDelimiter(decoded.text));
  } catch {
    return { ok: false, problem: 'unreadable' };
  }
  const [header, ...body] = table;
  if (!header || body.length === 0) return { ok: false, problem: 'empty' };
  const names = header.cells.map(key);
  if (names.some((n) => COORDINATE.test(n))) return { ok: false, problem: 'coordinates' };
  const at = (field: keyof typeof NAMES) =>
    names.findIndex((n) => NAMES[field].some((alias) => alias === n));
  const cols = {
    externalEventId: at('externalEventId'),
    memberNumber: at('memberNumber'),
    occurredAt: at('occurredAt'),
  };
  if (Object.values(cols).some((index) => index < 0))
    return { ok: false, problem: 'missingColumns' };
  if (body.length > VISIT_RULES.importMaxRows) return { ok: false, problem: 'tooManyRows' };
  const rows: VisitFileRow[] = [];
  const issues: VisitFileIssue[] = [];
  for (const line of body) {
    const externalEventId = (line.cells[cols.externalEventId] ?? '').trim();
    const number = (line.cells[cols.memberNumber] ?? '').trim();
    const occurredAt = instantOf(line.cells[cols.occurredAt] ?? '', zone);
    if (!EVENT_ID.test(externalEventId) || !MEMBER_NUMBER.test(number) || occurredAt === null) {
      issues.push({ file: line.row });
      continue;
    }
    rows.push({
      file: line.row,
      row: { externalEventId, memberNumber: Number(number), occurredAt },
    });
  }
  return { ok: true, rows, issues };
}
