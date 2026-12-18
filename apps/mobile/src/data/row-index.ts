import {
  COLLECTIONS,
  DRAFT_KIND,
  MARKER_KIND,
  OPERATION_KIND,
  collectionRows,
  draftRows,
  markerRows,
  operationRows,
  type Persisted,
  type Row,
  type RowKey,
} from './cache-rows';

/**
 * Which rows a write must change (MB-3.fast). Comparing the whole member with the stored rows on every set commit cost about
 * 28 ms on the reference phone (1700 rows walked to find the two that changed). The store never changes a list in place (it
 * replaces it with a copy), so a list that is the very same array as the one last written has the same rows, and the index
 * does not look at it. A list that is a new array is compared row by row, so the result is exactly what a full comparison
 * would give; the property test in `row-index.test.ts` holds it to that.
 *
 * An index is a value: `plan` returns the next index with the rows to write, and the caller adopts it only after the write
 * succeeded. A write that failed leaves the old index, whose next plan covers the same rows again.
 */
type RowsOfKind = ReadonlyMap<string, Row>;
/** What each kind was last written from, by identity: a list's array, the operations array, the drafts object. */
type Sources = ReadonlyMap<string, unknown>;
const NO_ROWS: readonly never[] = [];
const MARKER_SOURCE = {};
/** The kinds this version writes. Rows of any other kind found on disk are removed, as a full write removes them. */
const KINDS: readonly string[] = [MARKER_KIND, ...COLLECTIONS, OPERATION_KIND, DRAFT_KIND];

export interface RowPlan {
  upserts: Row[];
  deletes: RowKey[];
  /** The index once these rows are written. */
  index: RowIndex;
}
export interface RowIndex {
  plan(next: Persisted): RowPlan;
}

function sourceOf(kind: string, { data, operations, drafts }: Persisted): unknown {
  if (kind === MARKER_KIND) return MARKER_SOURCE;
  if (kind === OPERATION_KIND) return operations;
  if (kind === DRAFT_KIND) return drafts;
  return data[kind as keyof Persisted['data']] ?? NO_ROWS;
}
function rowsOf(kind: string, next: Persisted): Row[] {
  if (kind === MARKER_KIND) return markerRows();
  if (kind === OPERATION_KIND) return operationRows(next.operations);
  if (kind === DRAFT_KIND) return draftRows(next.drafts);
  return collectionRows(kind, next.data[kind as keyof Persisted['data']] ?? NO_ROWS);
}

function indexOf(byKind: ReadonlyMap<string, RowsOfKind>, sources: Sources): RowIndex {
  return {
    plan(next) {
      const upserts: Row[] = [];
      const deletes: RowKey[] = [];
      const nextByKind = new Map(byKind);
      const nextSources = new Map(sources);
      for (const kind of KINDS) {
        const source = sourceOf(kind, next);
        if (sources.get(kind) === source) continue;
        const before = byKind.get(kind);
        const rows = rowsOf(kind, next);
        const after = new Map<string, Row>();
        for (const row of rows) {
          after.set(row.id, row);
          const old = before?.get(row.id);
          if (!old || old.seq !== row.seq || old.value !== row.value) upserts.push(row);
        }
        for (const old of before?.values() ?? [])
          if (!after.has(old.id)) deletes.push({ kind, id: old.id });
        nextByKind.set(kind, after);
        nextSources.set(kind, source);
      }
      for (const [kind, rows] of byKind)
        if (!KINDS.includes(kind)) {
          for (const old of rows.values()) deletes.push({ kind, id: old.id });
          nextByKind.delete(kind);
        }
      return { upserts, deletes, index: indexOf(nextByKind, nextSources) };
    },
  };
}

/** An index over the rows found on disk. Nothing is known about their source yet, so the first plan compares every list. */
export function createRowIndex(rows: readonly Row[]): RowIndex {
  const byKind = new Map<string, Map<string, Row>>();
  for (const row of rows) {
    const ofKind = byKind.get(row.kind) ?? new Map<string, Row>();
    ofKind.set(row.id, row);
    byKind.set(row.kind, ofKind);
  }
  return indexOf(byKind, new Map());
}
