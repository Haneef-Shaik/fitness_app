import type { RowIssue } from './table';
import type { ImportPreview } from './use-import';

type Row = ImportPreview['rows'][number];

/**
 * Adds what the phone itself found in a row (a phone a spreadsheet rounded to a number) to the server's preview.
 * Such a row becomes an error, so it cannot be selected and cannot be saved with a wrong or missing number. Returns a
 * new preview; the counts follow the rows.
 */
export function mergeRowIssues(preview: ImportPreview, issues: readonly RowIssue[]): ImportPreview {
  const byRow = new Map<number, string[]>();
  for (const issue of issues) {
    const codes = byRow.get(issue.row) ?? [];
    if (!codes.includes(issue.code)) codes.push(issue.code);
    byRow.set(issue.row, codes);
  }
  const summary = { ...preview.summary };
  let changed = false;
  const rows = preview.rows.map((row): Row => {
    const codes = byRow.get(row.row);
    if (!codes) return row;
    changed = true;
    if (row.status === 'valid') summary.valid -= 1;
    else if (row.status === 'duplicate') summary.duplicates -= 1;
    else if (row.status === 'update') summary.updates -= 1;
    if (row.status !== 'error') summary.errors += 1;
    return {
      ...row,
      status: 'error',
      errors: [...codes, ...row.errors.filter((code) => !codes.includes(code))],
    };
  });
  return changed ? { ...preview, rows, summary } : preview;
}
