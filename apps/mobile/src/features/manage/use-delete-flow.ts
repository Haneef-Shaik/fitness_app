import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { useAction } from '@/features/training/parts/use-action';
import { isInUseRefusal } from './manage-commands';

/**
 * The shared shape of every delete in AP-1: the confirmation sends one command with one operation id, kept so Try again after a
 * lost reply is replayed by the server and never applied twice. A refusal because the item is used is not a failure: it sets
 * `inUse`, and the screen says so and offers to archive instead. Anything else goes through the usual failure panel.
 */
export function useDeleteFlow() {
  const { run, busy, failure, dismiss } = useAction();
  const [inUse, setInUse] = useState(false);
  const operationId = useRef(Crypto.randomUUID());
  /** `send` gets the operation id; `after` runs only when the server deleted it. */
  const confirm = (send: (operationId: string) => Promise<unknown>, after: () => void) =>
    run(async () => {
      setInUse(false);
      try {
        await send(operationId.current);
      } catch (error) {
        if (isInUseRefusal(error)) {
          setInUse(true);
          operationId.current = Crypto.randomUUID();
          return;
        }
        throw error;
      }
      operationId.current = Crypto.randomUUID();
      after();
    });
  return { confirm, busy, failure, inUse, clearInUse: () => setInUse(false), dismiss };
}
