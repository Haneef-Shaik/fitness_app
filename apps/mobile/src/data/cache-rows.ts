import type { Operation } from '@fitlog/domain';
import { emptyMemberData, type MemberData } from './types';

/**
 * The member's cache as rows (MB-3). One row per entity, per queued operation and per draft, so a durable commit writes the
 * rows that changed instead of the whole member: the cost of logging a set no longer grows with the size of the history.
 */
export interface Persisted {
  data: MemberData;
  operations: Operation[];
  drafts: Record<string, unknown>;
}
export interface Row {
  kind: string;
  id: string;
  /** Position in its list, so the lists read back in the order they were written. */
  seq: number;
  value: string;
}
export interface RowKey {
  kind: string;
  id: string;
}

/** Every list a member's data holds, read from the empty member so a list added to `MemberData` is stored from the day it exists. */
export const COLLECTIONS = Object.keys(emptyMemberData()) as (keyof MemberData)[];
const OPERATION = 'operation';
const DRAFT = 'draft';
/** Written with every cache, so a cache that holds an empty member still reads back as written and not as missing. */
const MARKER: Row = { kind: 'meta', id: 'member', seq: 0, value: '1' };

export const keyOf = (row: RowKey) => `${row.kind}\u0000${row.id}`;

/**
 * An entity is serialised once for as long as it is the same object. The store never changes an entity in place (it
 * replaces it with a copy), so an unchanged session keeps its object and its text, and only the entity that changed is
 * serialised on a commit.
 */
const encoded = new WeakMap<object, string>();
function encode(entity: object): string {
  let text = encoded.get(entity);
  if (text === undefined) {
    text = JSON.stringify(entity);
    encoded.set(entity, text);
  }
  return text;
}

/**
 * What makes an entity one row. The server keys exercises and recipes by id and version, and a favourite by its kind and id,
 * so the id alone would fold two of them into one row and lose one.
 */
export function rowIdOf(
  kind: string,
  entity: { id: string; version?: number; kind?: string },
): string {
  if (typeof entity.version === 'number') return `${entity.id}:${entity.version}`;
  if (kind === 'favourites') return `${entity.kind ?? ''}:${entity.id}`;
  return entity.id;
}

export function toRows({ data, operations, drafts }: Persisted): Row[] {
  const rows: Row[] = [MARKER];
  const taken = new Set<string>();
  // A cache written before a list existed has no such list: it reads as empty, as it did before.
  for (const kind of COLLECTIONS)
    ((data[kind] ?? []) as { id: string; version?: number; kind?: string }[]).forEach(
      (entity, seq) => {
        const id = rowIdOf(kind, entity);
        // Two entities on one row would silently lose one of them: fail loudly instead.
        if (taken.has(keyOf({ kind, id })))
          throw new Error(`Two ${kind} would be stored in the same row (${id})`);
        taken.add(keyOf({ kind, id }));
        rows.push({ kind, id, seq, value: encode(entity) });
      },
    );
  operations.forEach((operation, seq) =>
    rows.push({ kind: OPERATION, id: operation.id, seq, value: encode(operation) }),
  );
  Object.entries(drafts).forEach(([id, draft], seq) => {
    const value = JSON.stringify(draft);
    // JSON drops an undefined value, and so did the single value this replaces.
    if (value !== undefined) rows.push({ kind: DRAFT, id, seq, value });
  });
  return rows;
}

export function fromRows(rows: Row[]): Persisted | null {
  if (rows.length === 0) return null;
  const ordered = [...rows].sort((a, b) => a.seq - b.seq);
  const data: Record<string, unknown[]> = { ...emptyMemberData() };
  const operations: Operation[] = [];
  const drafts: Record<string, unknown> = {};
  for (const row of ordered) {
    const value: unknown = JSON.parse(row.value);
    if (row.kind === MARKER.kind) continue;
    if (row.kind === OPERATION) operations.push(value as Operation);
    else if (row.kind === DRAFT) drafts[row.id] = value;
    else (data[row.kind] ??= []).push(value);
  }
  return { data: data as unknown as MemberData, operations, drafts };
}

/** The rows to write and the rows to remove so that `previous` becomes `next`. A row whose text and place are the same is left alone. */
export function changesBetween(previous: Map<string, Row>, next: Row[]) {
  const upserts: Row[] = [];
  const seen = new Set<string>();
  for (const row of next) {
    const key = keyOf(row);
    seen.add(key);
    const old = previous.get(key);
    if (!old || old.seq !== row.seq || old.value !== row.value) upserts.push(row);
  }
  const deletes: RowKey[] = [];
  for (const [key, row] of previous)
    if (!seen.has(key)) deletes.push({ kind: row.kind, id: row.id });
  return { upserts, deletes };
}
