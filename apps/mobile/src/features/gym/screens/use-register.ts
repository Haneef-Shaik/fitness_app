import { useCallback, useEffect, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { GymRegisterPage, GymRegisterQuery } from '@fitlog/domain';
import { loadRegister } from '@/data/gym-register-api';

type Row = GymRegisterPage['rows'][number];

interface Loaded {
  readonly id: string;
  readonly rows: readonly Row[];
  readonly cursor: number | null;
  readonly today: string;
  /** When this phone got the answer. */
  readonly readAt: number;
}
interface Failure {
  readonly id: string;
  readonly error: unknown;
  readonly referenceId: string;
}

export type RegisterState =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly error: unknown; readonly referenceId: string }
  | { readonly status: 'ready' };

/**
 * The register read as a list that grows by cursor pages (G17.api: keyset on the member number). A new query
 * starts again from the first page; an answer for an older query never lands on a newer one.
 */
export function useRegister(gymId: string, query: GymRegisterQuery) {
  const key = JSON.stringify(query);
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Everything shown belongs to one read. An answer or failure for any other read (another query, gym or retry)
  // is simply not shown, so an older answer never lands on a newer query.
  const id = `${gymId}|${key}|${version}`;

  useEffect(() => {
    let current = true;
    loadRegister(gymId, JSON.parse(key) as GymRegisterQuery).then(
      (next) => {
        if (current) {
          setPage({
            id,
            rows: next.rows,
            cursor: next.nextCursor,
            today: next.today,
            readAt: Date.now(),
          });
          setFailure(null);
        }
      },
      (error: unknown) => {
        if (current) setFailure({ id, error, referenceId: Crypto.randomUUID() });
      },
    );
    return () => {
      current = false;
    };
  }, [gymId, key, id]);

  const shown = page && page.id === id ? page : null;
  const cursor = shown?.cursor ?? null;

  const loadMore = useCallback(() => {
    if (cursor === null || loadingMore) return;
    setLoadingMore(true);
    loadRegister(gymId, { ...(JSON.parse(key) as GymRegisterQuery), after: cursor }).then(
      (next) => {
        setPage((now) =>
          now && now.id === id
            ? { ...now, rows: [...now.rows, ...next.rows], cursor: next.nextCursor }
            : now,
        );
        setLoadingMore(false);
      },
      (error: unknown) => {
        setLoadingMore(false);
        setFailure({ id, error, referenceId: Crypto.randomUUID() });
      },
    );
  }, [cursor, gymId, id, key, loadingMore]);

  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const state: RegisterState =
    failure && failure.id === id
      ? { status: 'failed', error: failure.error, referenceId: failure.referenceId }
      : shown
        ? { status: 'ready' }
        : { status: 'loading' };

  return {
    rows: shown?.rows ?? [],
    /** The last rows read, for a picker that keeps them in place while the next search is on its way. */
    lastRows: page?.rows ?? [],
    /** The last failure, kept until a read succeeds, so "no connection" does not blink off and on while someone types. */
    lastError: failure?.error ?? null,
    today: shown?.today ?? null,
    /** When the rows on show were read, for a job that may not be done from old ones. */
    readAt: page?.readAt ?? null,
    state,
    hasMore: cursor !== null,
    loadingMore,
    loadMore,
    reload,
  };
}
