import { useEffect, useRef, useState } from 'react';
import { useNavigation } from 'expo-router';

/**
 * Stops a screen from being left while `active` (unsaved edits): the navigation event is held and `pending` says a dialog should
 * ask. `leave` then lets it through, `stay` drops it. `disarm` lets the screen's own navigation (after a delete) through.
 */
export function useLeaveGuard(active: boolean) {
  const navigation = useNavigation();
  const armed = useRef(active);
  const off = useRef(false);
  const [held, setHeld] = useState<(() => void) | null>(null);
  useEffect(() => {
    armed.current = active && !off.current;
  });
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (!armed.current) return;
        event.preventDefault();
        setHeld(() => () => {
          off.current = true;
          armed.current = false;
          navigation.dispatch(event.data.action);
        });
      }),
    [navigation],
  );
  return {
    pending: held !== null,
    stay: () => setHeld(null),
    leave: () => {
      const go = held;
      setHeld(null);
      go?.();
    },
    disarm: () => {
      off.current = true;
      armed.current = false;
    },
  };
}
