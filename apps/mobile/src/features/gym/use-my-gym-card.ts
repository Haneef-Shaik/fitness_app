import { useCallback, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { loadMyGymCard, type MyGymCard } from '@/data/gym-link-api';

export interface MyGymCardState {
  readonly card: MyGymCard | null;
  readonly failure: { readonly error: unknown; readonly referenceId: string } | null;
  readonly reload: () => void;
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
 */
export function useMyGymCard(gymId: string | null): MyGymCardState {
  const [held, setHeld] = useState<Held>({ gymId, card: null, failure: null });
  const latest = useRef(0);
  const run = useCallback(() => {
    if (gymId === null) return;
    const mine = ++latest.current;
    void loadMyGymCard(gymId).then(
      (card) => {
        if (latest.current === mine) setHeld({ gymId, card, failure: null });
      },
      (error: unknown) => {
        if (latest.current !== mine) return;
        const failure = { error, referenceId: Crypto.randomUUID() };
        setHeld((previous) => ({
          gymId,
          card: previous.gymId === gymId ? previous.card : null,
          failure,
        }));
      },
    );
  }, [gymId]);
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
  return {
    card: current ? held.card : null,
    failure: current ? held.failure : null,
    reload,
  };
}
