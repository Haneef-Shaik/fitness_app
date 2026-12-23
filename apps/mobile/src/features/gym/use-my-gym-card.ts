import { useCallback, useMemo, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { removalMark } from '@/data/copy-removals';
import { clearCachedCard, loadCachedCard, saveCachedCard } from '@/data/gym-card-cache';
import { forgetLinkedGym } from '@/data/gym-linked-cache';
import { loadMyGymCard, type MyGymCard } from '@/data/gym-link-api';
import type { MemberStore } from '@/data/member-store';

export interface MyGymCardState {
  readonly card: MyGymCard | null;
  readonly failure: { readonly error: unknown; readonly referenceId: string } | null;
  readonly reload: () => void;
  /** The card on show is the copy kept on this phone and no read has answered yet in this session. */
  readonly fromCache: boolean;
  /** When the kept copy was saved, while it is the one on show. */
  readonly cachedAt: string | null;
}

interface Held {
  readonly gymId: string | null;
  readonly card: MyGymCard | null;
  readonly failure: MyGymCardState['failure'];
}

/**
 * Loads the signed-in member's own card for one gym (`my_gym_card_v1`) whenever the screen comes into focus, so a freeze requested
 * or a payment recorded elsewhere shows on return. A failure keeps the card already shown (PRD 19.3) and carries an opaque support
 * reference made when it happened, never the error's own text. A card is never shown for a gym other than the one asked for, and
 * `gymId` null reads nothing: an account with no link asks for nothing.
 *
 * With a store, the copy kept on the phone (G19.app, NF-04) is on show from the first frame, so a cold start draws the card and its
 * Check in button before the network answers; each answer from the server replaces it and is kept for the next start.
 */
export function useMyGymCard(
  gymId: string | null,
  store: MemberStore | null = null,
  /** False for a screen that only shows the server's answer: the kept copy is still refreshed and removed through `store`. */
  { drawKept = true }: { readonly drawKept?: boolean } = {},
): MyGymCardState {
  const cached = useMemo(
    () => (drawKept && store !== null && gymId !== null ? loadCachedCard(store, gymId) : null),
    [drawKept, store, gymId],
  );
  const [held, setHeld] = useState<Held>({ gymId, card: null, failure: null });
  const [dropped, setDropped] = useState(false);
  const latest = useRef(0);
  const run = useCallback(() => {
    if (gymId === null) return;
    const mine = ++latest.current;
    // A removal while this read is in flight (a sign-out, the gym left) means its answer is not kept.
    const since = removalMark();
    void loadMyGymCard(gymId).then(
      (card) => {
        if (latest.current !== mine) return;
        setHeld({ gymId, card, failure: null });
        if (store !== null)
          void saveCachedCard(store, card, Date.now, since).catch(() => undefined);
      },
      (error: unknown) => {
        if (latest.current !== mine) return;
        // The server says this account is no longer linked to the gym: the kept copy (balance, receipts) must not go on showing.
        const code = (error as { code?: unknown } | null)?.code;
        if (store !== null && (code === 'PT404' || code === '42501')) {
          void clearCachedCard(store, gymId).catch(() => undefined);
          void forgetLinkedGym(store, gymId).catch(() => undefined);
          setDropped(true);
        }
        const failure = { error, referenceId: Crypto.randomUUID() };
        setHeld((previous) => ({
          gymId,
          card: previous.gymId === gymId ? previous.card : null,
          failure,
        }));
      },
    );
  }, [gymId, store]);
  useFocusEffect(
    useCallback(() => {
      run();
      return () => {
        latest.current += 1;
      };
    }, [run]),
  );
  const reload = useCallback(() => {
    setHeld((previous) => ({ ...previous, failure: null }));
    run();
  }, [run]);
  const current = held.gymId === gymId;
  const live = current ? held.card : null;
  return {
    card: live ?? (dropped ? null : (cached?.card ?? null)),
    failure: current ? held.failure : null,
    reload,
    fromCache: live === null && !dropped && cached !== null,
    cachedAt: live === null && !dropped ? (cached?.cachedAt ?? null) : null,
  };
}
