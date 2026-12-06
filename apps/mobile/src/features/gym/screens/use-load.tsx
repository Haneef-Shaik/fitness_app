import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import * as Crypto from 'expo-crypto';
import { t } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { StatePanel } from '@/ui';

export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'failed'; readonly error: unknown; readonly referenceId: string };

interface Settled<T> {
  readonly key: string;
  readonly version: number;
  readonly result: Exclude<LoadState<T>, { status: 'loading' }>;
}

/**
 * Runs a read when a screen opens and again on `reload`. A newer run replaces an older one, so a slow answer for
 * an earlier input never overwrites a later one; and a failure keeps its error out of the screen (ErrorState).
 */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const key = JSON.stringify(deps);
  const [version, setVersion] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    let current = true;
    latest.current().then(
      (data) => {
        if (current) setSettled({ key, version, result: { status: 'ready', data } });
      },
      (error: unknown) => {
        if (current) {
          setSettled({
            key,
            version,
            result: { status: 'failed', error, referenceId: Crypto.randomUUID() },
          });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [key, version]);
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  // What is shown is derived: an answer for other inputs is not shown, and a failure is replaced by "loading" while
  // the retry runs. A ready answer stays on screen while a reload runs, so the screen does not flash.
  const shown =
    settled &&
    settled.key === key &&
    (settled.result.status === 'ready' || settled.version === version)
      ? settled.result
      : null;
  const state: LoadState<T> = shown ?? { status: 'loading' };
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
