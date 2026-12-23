import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { AlertCommand } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';
import { sendAlertCommand } from './calls-api';
import { isConnectionProblem } from '../screens/command-error';
import { retentionErrorKey } from './copy-keys';

type Request = AlertCommand extends infer C
  ? C extends AlertCommand
    ? { readonly kind: C['kind']; readonly payload: C['payload'] }
    : never
  : never;

/** What became of a press: recorded, refused by the server, no answer, or ignored because another command was still going. */
export type SendResult = 'done' | 'refused' | 'offline' | 'ignored';

/** The alert or capture day a command is about, so a failure is shown beside it. */
const targetOf = (request: Request): string =>
  request.kind === 'coverage.mark' ? request.payload.date : request.payload.alertId;

/**
 * Sends the alert commands of one gym, one at a time. A retry of the very same request after a failure keeps its command id, so an
 * answer lost on the way back is not recorded twice. Ids are remembered per kind and target: a command about something else does not
 * forget them, and a changed request about the same thing replaces them, so an old id is never replayed over a newer answer.
 */
export function useAlertCommands(gymId: string) {
  const failed = useRef(new Map<string, { readonly payload: string; readonly id: string }>());
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ readonly target: string; readonly key: CopyKey } | null>(
    null,
  );

  async function send(request: Request): Promise<SendResult> {
    if (inFlight.current) return 'ignored';
    inFlight.current = true;
    setBusy(true);
    setProblem(null);
    const target = targetOf(request);
    const slot = `${request.kind}:${target}`;
    const payload = JSON.stringify(request.payload);
    const earlier = failed.current.get(slot);
    const id = earlier?.payload === payload ? earlier.id : Crypto.randomUUID();
    failed.current.set(slot, { payload, id });
    try {
      await sendAlertCommand({ id, gymId, ...request } as AlertCommand);
      failed.current.delete(slot);
      return 'done';
    } catch (error) {
      setProblem({ target, key: retentionErrorKey(error) });
      return isConnectionProblem(error) ? 'offline' : 'refused';
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { send, busy, problem, clearProblem: () => setProblem(null) };
}
