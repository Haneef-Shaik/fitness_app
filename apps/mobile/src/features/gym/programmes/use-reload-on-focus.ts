import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';

/** Reads again on coming back to the screen (the first focus is the load already running), so an edit elsewhere shows. */
export function useReloadOnFocus(reload: () => void) {
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) reload();
      focused.current = true;
    }, [reload]),
  );
}
