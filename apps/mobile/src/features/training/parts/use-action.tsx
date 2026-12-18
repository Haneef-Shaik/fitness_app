import { useCallback, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { ErrorState } from '@/states/ErrorState';

export interface Failure {
  /** Opaque: only its hash is shown, as the support reference (PRD 19.3). */
  id: string;
  error: unknown;
  retry: () => void;
}

/**
 * Runs a write the member asked for. While it runs the screen is busy; when it fails the failure keeps what the
 * member entered (the caller's state is untouched) and offers Try again with the same work, so a retry reuses the
 * same mutation identity the store already holds (PRD 19.3). A second press while one runs is ignored.
 */
export function useAction() {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async function run(work: () => Promise<unknown>): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await work();
      return true;
    } catch (error) {
      setFailure({
        id: Crypto.randomUUID(),
        error,
        retry: () => {
          void run(work);
        },
      });
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy, failure, dismiss: () => setFailure(null) };
}

/** L-03 inside a screen: what failed in words, Try again and a support reference, never the error's own message. */
export function ActionFailure({ failure }: { failure: Failure | null }) {
  if (!failure) return null;
  return (
    <ErrorState
      testID="action-failure"
      referenceId={failure.id}
      error={failure.error}
      onRetry={failure.retry}
    />
  );
}
