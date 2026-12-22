import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { AlertCommand } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';
import { sendAlertCommand } from './calls-api';
import { retentionErrorKey } from './copy-keys';

type Request = AlertCommand extends infer C
  ? C extends AlertCommand
    ? { readonly kind: C['kind']; readonly payload: C['payload'] }
    : never
  : never;

/**
 * Sends the alert commands of one gym, one at a time. A retry of the very same request after a failure keeps its command id, so an
 * answer lost on the way back is not recorded twice; a changed request, or anything after a success, gets a new id.
 */
export function useAlertCommands(gymId: string) {
  const failed = useRef<{ readonly key: string; readonly id: string } | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);

  async function send(request: Request): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setProblem(null);
    const key = JSON.stringify([request.kind, request.payload]);
    const id = failed.current?.key === key ? failed.current.id : Crypto.randomUUID();
    failed.current = { key, id };
    try {
      await sendAlertCommand({ id, gymId, ...request } as AlertCommand);
      failed.current = null;
      return true;
    } catch (error) {
      setProblem(retentionErrorKey(error));
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { send, busy, problem, clearProblem: () => setProblem(null) };
}
