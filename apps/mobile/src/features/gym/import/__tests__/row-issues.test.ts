import { mergeRowIssues } from '../row-issues';
import type { ImportPreview } from '../use-import';

const row = (
  n: number,
  status: ImportPreview['rows'][number]['status'],
  errors: string[] = [],
): ImportPreview['rows'][number] => ({
  row: n,
  status,
  errors,
  warnings: [],
  normalized: { name: `Name ${n}` },
  duplicate: null,
});

const PREVIEW: ImportPreview = {
  batchId: '99999999-9999-4999-8999-999999999999',
  status: 'previewed',
  mode: 'create_update',
  previewHash: 'hash-1',
  summary: { rows: 5, valid: 2, errors: 1, duplicates: 1, updates: 1 },
  rows: [
    row(2, 'valid'),
    row(3, 'error', ['NAME_REQUIRED']),
    row(4, 'duplicate'),
    row(5, 'update'),
    row(6, 'valid'),
  ],
};

describe('mergeRowIssues', () => {
  test('with no issues the preview is returned as it is', () => {
    expect(mergeRowIssues(PREVIEW, [])).toBe(PREVIEW);
  });

  test('a flagged row becomes an error that cannot be selected, with the server’s own findings kept', () => {
    const merged = mergeRowIssues(PREVIEW, [
      { row: 2, code: 'PHONE_STORED_AS_NUMBER' },
      { row: 3, code: 'PHONE_STORED_AS_NUMBER' },
    ]);
    expect(merged.rows.map((r) => r.status)).toEqual([
      'error',
      'error',
      'duplicate',
      'update',
      'valid',
    ]);
    expect(merged.rows[0]?.errors).toEqual(['PHONE_STORED_AS_NUMBER']);
    expect(merged.rows[1]?.errors).toEqual(['PHONE_STORED_AS_NUMBER', 'NAME_REQUIRED']);
  });

  test('the counts follow the rows, whatever the row was before', () => {
    const merged = mergeRowIssues(PREVIEW, [
      { row: 2, code: 'PHONE_STORED_AS_NUMBER' },
      { row: 3, code: 'PHONE_STORED_AS_NUMBER' },
      { row: 4, code: 'PHONE_STORED_AS_NUMBER' },
      { row: 5, code: 'PHONE_STORED_AS_NUMBER' },
    ]);
    expect(merged.summary).toEqual({ rows: 5, valid: 1, errors: 4, duplicates: 0, updates: 0 });
  });

  test('does not change the preview it was given, and ignores a row the server did not return', () => {
    const before = JSON.stringify(PREVIEW);
    const merged = mergeRowIssues(PREVIEW, [{ row: 99, code: 'PHONE_STORED_AS_NUMBER' }]);
    expect(JSON.stringify(PREVIEW)).toBe(before);
    expect(merged.rows).toEqual(PREVIEW.rows);
    expect(merged.summary).toEqual(PREVIEW.summary);
  });

  test('the same code twice on a row is shown once', () => {
    const merged = mergeRowIssues(PREVIEW, [
      { row: 2, code: 'PHONE_STORED_AS_NUMBER' },
      { row: 2, code: 'PHONE_STORED_AS_NUMBER' },
    ]);
    expect(merged.rows[0]?.errors).toEqual(['PHONE_STORED_AS_NUMBER']);
  });
});
