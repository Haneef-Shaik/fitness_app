import { useRef } from 'react';
import * as Crypto from 'expo-crypto';

/**
 * One operation id per kind of write and its input, kept across a failure so Try again replays the same command and the server
 * applies it once. A different input (another name, archive after rename) gets a new id, because the server refuses an id it has
 * seen with other input. `settled` after a success starts the next write fresh.
 */
export function useOperationId() {
  const current = useRef<{ key: string; id: string } | null>(null);
  return {
    idFor(key: string): string {
      if (current.current?.key !== key) current.current = { key, id: Crypto.randomUUID() };
      return current.current.id;
    },
    settled() {
      current.current = null;
    },
  };
}
