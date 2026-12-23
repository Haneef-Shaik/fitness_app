import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';

/** Runs `again` when the screen is shown again (not on its first showing, which is already loading). */
export function useRefocus(again: () => void): void {
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) again();
      seen.current = true;
    }, [again]),
  );
}
