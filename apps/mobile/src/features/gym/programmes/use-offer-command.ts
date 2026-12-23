import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { OfferCommand } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOfferCommand } from '@/data/gym-offers-api';
import type { CopyKey } from '@/lib/i18n';
import { offerErrorKey } from './offer-copy';

type Request = OfferCommand extends infer C
  ? C extends OfferCommand
    ? { readonly kind: C['kind']; readonly payload: C['payload'] }
    : never
  : never;

export type SendResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly key: CopyKey | null };

/**
 * Sends the programme commands of one gym, one at a time, and only while the signed-in account is still the one on screen. A retry of
 * the very same request keeps its command id, so an answer lost on the way back is not applied twice; a changed request gets a new one.
 */
export function useOfferCommand(gymId: string) {
  const { store } = useMember();
  const failed = useRef(new Map<string, { readonly payload: string; readonly id: string }>());
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);

  async function send(request: Request): Promise<SendResult> {
    if (inFlight.current) return { ok: false, key: null };
    inFlight.current = true;
    setBusy(true);
    setProblem(null);
    const payload = JSON.stringify(request.payload);
    const earlier = failed.current.get(request.kind);
    const id = earlier?.payload === payload ? earlier.id : Crypto.randomUUID();
    failed.current.set(request.kind, { payload, id });
    try {
      await store.assertSignedIn();
      const data = await sendOfferCommand({ id, gymId, ...request } as OfferCommand);
      // Anything that went through may have changed what an older, unanswered request meant: none of their ids is replayed now.
      failed.current.clear();
      return { ok: true, data };
    } catch (error) {
      const key = offerErrorKey(error);
      setProblem(key);
      return { ok: false, key };
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { send, busy, problem, clearProblem: () => setProblem(null) };
}
