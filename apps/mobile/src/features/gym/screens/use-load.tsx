import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import * as Crypto from 'expo-crypto';
import { t } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { StatePanel } from '@/ui';

export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'failed'; readonly error: unknown; readonly referenceId: string };

/**
 * Runs a read when a screen opens and again on `reload`. A newer run replaces an older one, so a slow answer for
 * an earlier input never overwrites a later one; and a failure keeps its error out of the screen (ErrorState).
 */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const run = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const reload = useCallback(() => {
    const mine = (run.current += 1);
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    loadRef.current().then(
      (data) => {
        if (run.current === mine) setState({ status: 'ready', data });
      },
      (error: unknown) => {
        if (run.current === mine) {
          setState({ status: 'failed', error, referenceId: Crypto.randomUUID() });
        }
      },
    );
  }, []);
  useEffect(() => {
    reload();
    return () => {
      run.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller names what a new read depends on
  }, deps);
  return { state, reload };
}

/** Loading, error and ready states for one read, so every screen shows them the same way (PRD 19.3). */
export function LoadGate<T>({
  state,
  onRetry,
  children,
}: {
  readonly state: LoadState<T>;
  readonly onRetry: () => void;
  readonly children: (data: T) => ReactNode;
}) {
  if (state.status === 'loading') return <StatePanel kind="loading" title={t('loadingData')} />;
  if (state.status === 'failed') {
    return <ErrorState referenceId={state.referenceId} error={state.error} onRetry={onRetry} />;
  }
  return <>{children(state.data)}</>;
}
