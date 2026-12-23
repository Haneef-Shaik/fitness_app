import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { isConnectionProblem } from '@/features/gym/screens/command-error';
import type { CopyKey } from '@/lib/i18n';
import { challengeErrorKey, isBehind } from './challenge-view';

/**
 * Sends one command at a time. The command id belongs to what is being asked (`key`): after no answer the same ask goes again
 * with the same id, so it cannot be done twice; a success or a refusal ends that id. A refusal that shows the screen is behind
 * the server calls `onBehind`, so it is read again.
 */
export function useCommand(onBehind?: () => void) {
  const ids = useRef(new Map<string, string>());
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CopyKey | null>(null);

  async function run(key: string, send: (id: string) => Promise<unknown>): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setError(null);
    const id = ids.current.get(key) ?? Crypto.randomUUID();
    ids.current.set(key, id);
    try {
      await send(id);
      ids.current.delete(key);
      return true;
    } catch (failure) {
      if (!isConnectionProblem(failure)) ids.current.delete(key);
      setError(challengeErrorKey(failure));
      if (isBehind(failure)) onBehind?.();
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return { run, busy, error, clear: () => setError(null) };
}
