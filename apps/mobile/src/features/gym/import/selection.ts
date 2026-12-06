import type { ImportCommitInput } from '@/data/gym-register-api';

/**
 * Which previewed rows the commit will save (PRD 12.3, AC06). Valid rows and updates start selected; a row with
 * an error can never be selected; a possible duplicate is saved only after it has been reviewed on its own.
 * Every function returns a new selection and leaves the old one as it was.
 */
export type PreviewStatus = 'valid' | 'error' | 'duplicate' | 'update';
export interface PreviewRow {
  readonly row: number;
  readonly status: PreviewStatus;
}
export interface Selection {
  readonly selected: readonly number[];
  readonly reviewed: readonly number[];
}

const sorted = (rows: Iterable<number>): number[] => [...new Set(rows)].sort((a, b) => a - b);
const savesByDefault = (status: PreviewStatus) => status === 'valid' || status === 'update';

export function initialSelection(rows: readonly PreviewRow[]): Selection {
  return {
    selected: sorted(rows.filter((r) => savesByDefault(r.status)).map((r) => r.row)),
    reviewed: [],
  };
}

export function toggleRow(
  selection: Selection,
  rows: readonly PreviewRow[],
  row: number,
): Selection {
  const target = rows.find((r) => r.row === row);
  if (!target || target.status === 'error') return selection;
  if (selection.selected.includes(row)) {
    return {
      selected: selection.selected.filter((n) => n !== row),
      reviewed: selection.reviewed.filter((n) => n !== row),
    };
  }
  return {
    selected: sorted([...selection.selected, row]),
    reviewed:
      target.status === 'duplicate' ? sorted([...selection.reviewed, row]) : selection.reviewed,
  };
}

export function selectAllValid(selection: Selection, rows: readonly PreviewRow[]): Selection {
  const valid = rows.filter((r) => savesByDefault(r.status)).map((r) => r.row);
  return { selected: sorted([...selection.selected, ...valid]), reviewed: selection.reviewed };
}

/** The commit for this selection, or null when nothing savable is selected. */
export function commitPayload(
  preview: {
    readonly batchId: string;
    readonly previewHash: string;
    readonly rows: readonly PreviewRow[];
  },
  selection: Selection,
  noticeVersion: string,
): ImportCommitInput | null {
  const status = new Map(preview.rows.map((r) => [r.row, r.status] as const));
  const reviewed = selection.reviewed.filter(
    (n) => selection.selected.includes(n) && status.get(n) === 'duplicate',
  );
  const selectedRows = sorted(
    selection.selected.filter((n) => {
      const s = status.get(n);
      return s !== undefined && s !== 'error' && (s !== 'duplicate' || reviewed.includes(n));
    }),
  );
  if (selectedRows.length === 0) return null;
  return {
    batchId: preview.batchId,
    previewHash: preview.previewHash,
    selectedRows,
    noticeVersion,
    ...(reviewed.length > 0 ? { reviewedDuplicates: sorted(reviewed) } : {}),
  };
}
