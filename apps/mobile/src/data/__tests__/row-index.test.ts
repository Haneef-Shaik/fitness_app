import type { Operation } from '@fitlog/domain';
import { REALISTIC_HISTORY, seedMemberData } from '../commit-benchmark-seed';
import { toRows, type Persisted, type Row } from '../cache-rows';
import { createRowIndex, type RowIndex } from '../row-index';
import { emptyMemberData } from '../types';

/**
 * The row index (MB-3.fast) finds the rows a commit changed without walking the whole member. Whatever it skips must be
 * exactly what a full comparison would have found unchanged, so every test here holds it to the full comparison.
 */

const owner = '00000000-0000-4000-8000-0000000000b3';
const small = { ...REALISTIC_HISTORY, completedSessions: 6, foods: 12, meals: 15, exercises: 30 };
const key = (row: { kind: string; id: string }) => `${row.kind}\u0000${row.id}`;

const operation = (n: number): Operation => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  ownerId: owner,
  entityId: '00000000-0000-4000-8000-0000000000e1',
  kind: 'set.commit',
  baseRevision: n,
  payload: { n } as unknown as Operation['payload'],
  createdAt: '2026-12-18T07:00:00.000Z',
  dependencies: [],
  attempts: 0,
  status: 'pending',
  error: null,
});
const member = (): Persisted => ({
  data: seedMemberData(owner, small),
  operations: [],
  drafts: {},
});

/** The rows a full write would leave, and the rows it would touch, by the plain comparison of two complete row lists. */
function fullDiff(before: Map<string, Row>, next: Persisted) {
  const rows = toRows(next);
  const upserts = rows.filter((row) => {
    const old = before.get(key(row));
    return !old || old.seq !== row.seq || old.value !== row.value;
  });
  const seen = new Set(rows.map(key));
  const deletes = [...before.values()].filter((row) => !seen.has(key(row)));
  return { rows, upserts, deletes };
}
const asMap = (rows: Row[]) => new Map(rows.map((row) => [key(row), row]));
const names = (rows: { kind: string; id: string }[]) => rows.map(key).sort();

describe('row index', () => {
  it('on its first plan after a load compares everything, like the full comparison', () => {
    const next = member();
    const disk = toRows({ ...next, drafts: { a: 1 } }).filter((row) => row.kind !== 'meals');
    const plan = createRowIndex(disk).plan(next);
    const expected = fullDiff(asMap(disk), next);
    expect(names(plan.upserts)).toEqual(names(expected.upserts));
    expect(names(plan.deletes)).toEqual(names(expected.deletes));
    expect(plan.upserts.some((row) => row.kind === 'meals')).toBe(true);
    expect(plan.deletes).toEqual([{ kind: 'draft', id: 'a' }]);
  });

  it('plans nothing for a copy of the same data held in new arrays', () => {
    const next = member();
    const index = createRowIndex(toRows(next));
    const copy: Persisted = {
      data: Object.fromEntries(
        Object.entries(next.data).map(([kind, list]) => [kind, [...(list as unknown[])]]),
      ) as unknown as Persisted['data'],
      operations: [],
      drafts: {},
    };
    const plan = index.plan(copy);
    expect(plan.upserts).toEqual([]);
    expect(plan.deletes).toEqual([]);
  });

  it('does not walk a list whose array is the same one it saw last time', () => {
    const base = member();
    // Every read of a meal's id is counted: a list that was walked would read each one.
    let reads = 0;
    const counted = base.data.meals.map((meal) =>
      Object.defineProperty({ ...meal }, 'id', {
        enumerable: true,
        get: () => {
          reads += 1;
          return meal.id;
        },
      }),
    );
    const start: Persisted = { ...base, data: { ...base.data, meals: counted } };
    const first = createRowIndex(toRows(start)).plan(start).index;
    expect(reads).toBeGreaterThan(counted.length - 1);
    reads = 0;
    const ops = [operation(1)];
    const stringify = jest.spyOn(JSON, 'stringify');
    const session = base.data.sessions[0] as Persisted['data']['sessions'][number];
    const next: Persisted = {
      data: {
        ...start.data,
        sessions: [{ ...session, revision: session.revision + 1 }, ...base.data.sessions.slice(1)],
      },
      operations: ops,
      drafts: base.drafts,
    };
    const plan = first.plan(next);
    // The new session and the new operation are the only entities serialised, and the meals are not even visited.
    expect(stringify).toHaveBeenCalledTimes(2);
    stringify.mockRestore();
    expect(reads).toBe(0);
    expect(names(plan.upserts)).toEqual(
      names([
        { kind: 'sessions', id: session.id },
        { kind: 'operation', id: ops[0]?.id ?? '' },
      ]),
    );
    expect(plan.deletes).toEqual([]);
  });

  it('gives the same rows as the full comparison over a long run of different changes', () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    let state: Persisted = member();
    let index: RowIndex = createRowIndex([]);
    let stored = new Map<string, Row>();
    for (let step = 0; step < 150; step++) {
      const sessions = state.data.sessions;
      const meals = state.data.meals;
      const pick = random(9);
      let next: Persisted = state;
      if (pick === 0 && sessions.length > 0) {
        const i = random(sessions.length);
        const target = sessions[i] as (typeof sessions)[number];
        next = {
          ...state,
          data: {
            ...state.data,
            sessions: sessions.map((s, at) => (at === i ? { ...target, notes: `n${step}` } : s)),
          },
        };
      } else if (pick === 1)
        next = { ...state, operations: [...state.operations, operation(step + 100)] };
      else if (pick === 2 && state.operations.length > 0)
        next = { ...state, operations: state.operations.slice(random(state.operations.length)) };
      else if (pick === 3 && meals.length > 1)
        next = { ...state, data: { ...state.data, meals: meals.slice(random(meals.length)) } };
      else if (pick === 4 && sessions.length > 1)
        next = { ...state, data: { ...state.data, sessions: [...sessions].reverse() } };
      else if (pick === 5)
        next = { ...state, drafts: { ...state.drafts, [`d${random(4)}`]: step } };
      else if (pick === 6 && Object.keys(state.drafts).length > 0) next = { ...state, drafts: {} };
      else if (pick === 7)
        next = { ...state, data: { ...state.data, goals: [...state.data.goals] } };
      else if (pick === 8 && sessions.length > 2)
        next = {
          ...state,
          data: { ...state.data, sessions: sessions.filter((_, at) => at !== 1) },
        };

      const expected = fullDiff(stored, next);
      const plan = index.plan(next);
      expect(names(plan.upserts)).toEqual(names(expected.upserts));
      expect(names(plan.deletes)).toEqual(names(expected.deletes));
      // Adopt the plan as a successful write would.
      stored = asMap(expected.rows);
      index = plan.index;
      state = next;
    }
  });

  it('a plan whose write failed can be planned again: the index it came from is not changed', () => {
    const base = member();
    const index = createRowIndex(toRows(base));
    const next: Persisted = { ...base, operations: [operation(1)] };
    const once = index.plan(next);
    const again = index.plan(next);
    expect(names(again.upserts)).toEqual(names(once.upserts));
    expect(once.upserts).toHaveLength(1);
  });

  it('refuses two entities that would share a row, instead of dropping one', () => {
    const base = member();
    const meal = base.data.meals[0] as Persisted['data']['meals'][number];
    expect(() =>
      createRowIndex([]).plan({ ...base, data: { ...base.data, meals: [meal, { ...meal }] } }),
    ).toThrow(/Two meals would be stored in the same row/);
  });

  it('removes rows of a kind this version does not write, as a full write does', () => {
    const base: Persisted = { data: emptyMemberData(), operations: [], drafts: {} };
    const disk: Row[] = [...toRows(base), { kind: 'legacy-kind', id: 'x', seq: 0, value: '1' }];
    const plan = createRowIndex(disk).plan(base);
    expect(plan.deletes).toEqual([{ kind: 'legacy-kind', id: 'x' }]);
    expect(plan.index.plan(base).deletes).toEqual([]);
  });

  it('stores no row for a draft whose value is undefined, and removes it when a draft becomes undefined', () => {
    const base: Persisted = {
      data: emptyMemberData(),
      operations: [],
      drafts: { a: 1, b: undefined },
    };
    const first = createRowIndex([]).plan(base);
    expect(first.upserts.filter((row) => row.kind === 'draft').map((row) => row.id)).toEqual(['a']);
    const next = first.index.plan({ ...base, drafts: { a: undefined } });
    expect(next.deletes).toEqual([{ kind: 'draft', id: 'a' }]);
    expect(next.upserts).toEqual([]);
  });

  it('reorders operations by their place', () => {
    const base: Persisted = {
      data: emptyMemberData(),
      operations: [operation(1), operation(2), operation(3)],
      drafts: {},
    };
    const first = createRowIndex([]).plan(base).index;
    const reversed = first.plan({ ...base, operations: [...base.operations].reverse() });
    expect(reversed.upserts.map((row) => [row.id, row.seq])).toEqual(
      expect.arrayContaining([
        [operation(1).id, 2],
        [operation(3).id, 0],
      ]),
    );
    expect(first.plan(base).upserts).toEqual([]);
  });
});
