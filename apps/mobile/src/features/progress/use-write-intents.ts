import { useCallback, useRef } from 'react';
import * as Crypto from 'expo-crypto';

/** One intended write: the operation id and the exact input of its first send. */
export interface WriteIntent<T> {
  readonly operationId: string;
  readonly input: T;
}

/**
 * Keeps one operation id per intended write (PRD 19.3). The first attempt at an intent fixes its id and its input; every
 * retry of the same intent resends both unchanged, so the server replays a write whose reply was lost instead of applying
 * it twice. A different intent (another key) gets its own id. `settle` forgets an intent once its write succeeded, so the
 * next change, even to the same values, is a new write.
 */
export function useWriteIntents() {
  const intents = useRef<ReadonlyMap<string, WriteIntent<unknown>>>(new Map());
  const intentFor = useCallback(<T>(key: string, input: T): WriteIntent<T> => {
    const kept = intents.current.get(key) as WriteIntent<T> | undefined;
    if (kept) return kept;
    const made: WriteIntent<T> = { operationId: Crypto.randomUUID(), input };
    intents.current = new Map(intents.current).set(key, made);
    return made;
  }, []);
  const settle = useCallback((key: string) => {
    const next = new Map(intents.current);
    next.delete(key);
    intents.current = next;
  }, []);
  return { intentFor, settle };
}
