import {
  commitPayload,
  initialSelection,
  selectAllValid,
  toggleRow,
  type PreviewRow,
} from '../selection';

const BATCH = '11111111-1111-4111-8111-111111111111';
const row = (n: number, status: PreviewRow['status']): PreviewRow => ({ row: n, status });
const ROWS: readonly PreviewRow[] = [
  row(2, 'valid'),
  row(3, 'error'),
  row(4, 'duplicate'),
  row(5, 'valid'),
  row(6, 'update'),
];
const PREVIEW = { batchId: BATCH, previewHash: 'hash-1', rows: ROWS };

describe('import selection (AC06: only selected rows are saved)', () => {
  test('starts with the valid rows and updates selected; errors and duplicates are not', () => {
    expect(initialSelection(ROWS)).toEqual({ selected: [2, 5, 6], reviewed: [] });
  });

  test('a row with an error can never be selected', () => {
    const next = toggleRow(initialSelection(ROWS), ROWS, 3);
    expect(next.selected).toEqual([2, 5, 6]);
  });

  test('a duplicate is selected only by reviewing it, and un-selecting it drops the review', () => {
    const reviewed = toggleRow(initialSelection(ROWS), ROWS, 4);
    expect(reviewed).toEqual({ selected: [2, 4, 5, 6], reviewed: [4] });
    expect(toggleRow(reviewed, ROWS, 4)).toEqual({ selected: [2, 5, 6], reviewed: [] });
  });

  test('toggling a valid row removes it and adds it back, without touching the old state', () => {
    const start = initialSelection(ROWS);
    const off = toggleRow(start, ROWS, 5);
    expect(off.selected).toEqual([2, 6]);
    expect(start.selected).toEqual([2, 5, 6]);
    expect(toggleRow(off, ROWS, 5).selected).toEqual([2, 5, 6]);
  });

  test('an unknown row number changes nothing', () => {
    const start = initialSelection(ROWS);
    expect(toggleRow(start, ROWS, 99)).toEqual(start);
  });

  test('select all valid keeps reviewed duplicates and drops nothing else', () => {
    const picked = toggleRow(initialSelection(ROWS), ROWS, 4);
    const none = { selected: [], reviewed: [] };
    expect(selectAllValid(none, ROWS)).toEqual({ selected: [2, 5, 6], reviewed: [] });
    expect(selectAllValid(picked, ROWS).selected).toEqual([2, 4, 5, 6]);
  });

  test('the commit carries the batch, the preview hash, the sorted selection and the notice version', () => {
    expect(commitPayload(PREVIEW, { selected: [6, 2], reviewed: [] }, 'notice:v1')).toEqual({
      batchId: BATCH,
      previewHash: 'hash-1',
      selectedRows: [2, 6],
      noticeVersion: 'notice:v1',
    });
  });

  test('reviewed duplicates are sent, and only those that are also selected', () => {
    const payload = commitPayload(PREVIEW, { selected: [2, 4], reviewed: [4, 9] }, 'n');
    expect(payload?.reviewedDuplicates).toEqual([4]);
  });

  test('an empty selection has no commit, and a selected error row is never sent', () => {
    expect(commitPayload(PREVIEW, { selected: [], reviewed: [] }, 'n')).toBeNull();
    expect(commitPayload(PREVIEW, { selected: [3], reviewed: [] }, 'n')).toBeNull();
    expect(commitPayload(PREVIEW, { selected: [2, 3], reviewed: [] }, 'n')?.selectedRows).toEqual([
      2,
    ]);
  });

  test('a duplicate that is selected without a review is not sent', () => {
    expect(commitPayload(PREVIEW, { selected: [2, 4], reviewed: [] }, 'n')?.selectedRows).toEqual([
      2,
    ]);
  });
});
