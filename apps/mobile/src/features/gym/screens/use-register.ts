import { useCallback, useEffect, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { GymRegisterPage, GymRegisterQuery } from '@fitlog/domain';
import { loadRegister } from '@/data/gym-register-api';

type Row = GymRegisterPage['rows'][number];

export type RegisterState =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly error: unknown; readonly referenceId: string }
  | { readonly status: 'ready' };

/**
 * The register read as a list that grows by cursor pages (G17.api: keyset on the member number). A new query
 * starts again from the first page; an answer for an older query never lands on a newer one.
 */
export function useRegister(gymId: string, query: GymRegisterQuery) {
  const [rows, setRows] = useState<readonly Row[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [today, setToday] = useState<string | null>(null);
  const [state, setState] = useState<RegisterState>({ status: 'loading' });
  const [loadingMore, setLoadingMore] = useState(false);
  const run = useRef(0);
  const key = JSON.stringify(query);

  const first = useCallback(() => {
    const mine = (run.current += 1);
    setState({ status: 'loading' });
    loadRegister(gymId, JSON.parse(key) as GymRegisterQuery).then(
      (page) => {
        if (run.current !== mine) return;
        setRows(page.rows);
        setCursor(page.nextCursor);
        setToday(page.today);
        setState({ status: 'ready' });
      },
      (error: unknown) => {
        if (run.current === mine) {
          setState({ status: 'failed', error, referenceId: Crypto.randomUUID() });
        }
      },
    );
  }, [gymId, key]);

  useEffect(() => {
    first();
    return () => {
      run.current += 1;
    };
  }, [first]);

  const loadMore = useCallback(() => {
    if (cursor === null || loadingMore) return;
    const mine = run.current;
    setLoadingMore(true);
    loadRegister(gymId, { ...(JSON.parse(key) as GymRegisterQuery), after: cursor }).then(
      (page) => {
        if (run.current !== mine) return;
        setRows((current) => [...current, ...page.rows]);
        setCursor(page.nextCursor);
        setLoadingMore(false);
      },
      (error: unknown) => {
        if (run.current !== mine) return;
        setLoadingMore(false);
        setState({ status: 'failed', error, referenceId: Crypto.randomUUID() });
      },
    );
  }, [cursor, gymId, key, loadingMore]);

  return { rows, today, state, hasMore: cursor !== null, loadingMore, loadMore, reload: first };
}
