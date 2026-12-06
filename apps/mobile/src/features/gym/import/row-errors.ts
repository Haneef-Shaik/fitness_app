import type { CopyKey } from '@/lib/i18n';
import type { ReadProblem } from './table';

/** The row codes the server's preview can return (supabase g17_register_import), each with its own sentence. */
const ROW_ERROR_KEYS: Readonly<Record<string, CopyKey>> = {
  NAME_REQUIRED: 'ownRowErr_NAME_REQUIRED',
  NAME_TOO_LONG: 'ownRowErr_NAME_TOO_LONG',
  PHONE_INVALID: 'ownRowErr_PHONE_INVALID',
  EMAIL_INVALID: 'ownRowErr_EMAIL_INVALID',
  AGE_STATUS_REQUIRED: 'ownRowErr_AGE_STATUS_REQUIRED',
  AGE_STATUS_INVALID: 'ownRowErr_AGE_STATUS_INVALID',
  MINOR_DISABLED: 'ownRowErr_MINOR_DISABLED',
  JOINED_ON_REQUIRED: 'ownRowErr_JOINED_ON_REQUIRED',
  JOINED_ON_INVALID: 'ownRowErr_JOINED_ON_INVALID',
  EXTERNAL_ID_TOO_LONG: 'ownRowErr_EXTERNAL_ID_TOO_LONG',
  TAGS_INVALID: 'ownRowErr_TAGS_INVALID',
  OPENING_DUE_INVALID: 'ownRowErr_OPENING_DUE_INVALID',
  FINANCIAL_COLUMNS_NEED_OWNER_OR_MANAGER: 'ownRowErr_FINANCIAL_COLUMNS_NEED_OWNER_OR_MANAGER',
  FINANCIAL_COLUMNS_IGNORED: 'ownRowErr_FINANCIAL_COLUMNS_IGNORED',
  PLAN_UNKNOWN: 'ownRowErr_PLAN_UNKNOWN',
  PLAN_AMBIGUOUS: 'ownRowErr_PLAN_AMBIGUOUS',
  PLAN_ARCHIVED: 'ownRowErr_PLAN_ARCHIVED',
  STARTS_ON_REQUIRED: 'ownRowErr_STARTS_ON_REQUIRED',
  STARTS_ON_INVALID: 'ownRowErr_STARTS_ON_INVALID',
  STARTS_ON_NEEDS_PLAN: 'ownRowErr_STARTS_ON_NEEDS_PLAN',
  ENDS_ON_INVALID: 'ownRowErr_ENDS_ON_INVALID',
  ENDS_ON_NEEDS_PLAN: 'ownRowErr_ENDS_ON_NEEDS_PLAN',
  ENDS_BEFORE_START: 'ownRowErr_ENDS_BEFORE_START',
  ROW_NUMBER_INVALID: 'ownRowErr_ROW_NUMBER_INVALID',
  VALUE_NOT_TEXT: 'ownRowErr_VALUE_NOT_TEXT',
  // Found on the phone, not by the server: a spreadsheet rounded the phone number, or its shape is wrong.
  PHONE_STORED_AS_NUMBER: 'ownRowErr_PHONE_STORED_AS_NUMBER',
  PHONE_TOO_SHORT: 'ownRowErr_PHONE_TOO_SHORT',
  PHONE_TOO_LONG: 'ownRowErr_PHONE_TOO_LONG',
  PHONE_BAD_START: 'ownRowErr_PHONE_BAD_START',
  PHONE_NOT_DIGITS: 'ownRowErr_PHONE_NOT_DIGITS',
};

/** The sentence for a row code. A code this build does not know is a generic sentence, never the raw code. */
export function rowErrorKey(code: string): CopyKey {
  return ROW_ERROR_KEYS[code] ?? 'ownRowErrorUnknown';
}

export const ROW_ERROR_CODES = Object.keys(ROW_ERROR_KEYS);

const READ_PROBLEM_KEYS: Readonly<Record<ReadProblem, CopyKey>> = {
  empty: 'ownCsvEmpty',
  noNameColumn: 'ownCsvNoName',
  tooManyRows: 'ownCsvTooMany',
  tooLarge: 'ownCsvTooLarge',
  cellTooLong: 'ownCsvCell',
  ragged: 'ownCsvRagged',
  badQuote: 'ownCsvQuote',
  duplicateColumn: 'ownCsvDuplicateColumn',
  binary: 'ownFileBinary',
  unreadable: 'ownFileUnreadable',
  unsupportedType: 'ownFileUnsupported',
  unsafeFile: 'ownFileUnsafe',
  missing: 'ownFileMissing',
};
export const csvProblemKey = (problem: ReadProblem): CopyKey => READ_PROBLEM_KEYS[problem];
