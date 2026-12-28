import { useEffect, useSyncExternalStore } from 'react';

// How many sheets and dialogs are open. Each is a native window over the screen, so the route alone does not say whether
// the member is in the middle of something.
let open = 0;
const listeners = new Set<() => void>();

function change(by: 1 | -1) {
  open += by;
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const anyOpen = () => open > 0;

/** Every `Sheet` and `Dialog` counts itself while it is visible. */
export function useCountedWindow(visible: boolean): void {
  useEffect(() => {
    if (!visible) return undefined;
    change(1);
    return () => change(-1);
  }, [visible]);
}

/** Whether any sheet or dialog is open now. */
export const useWindowOpen = (): boolean => useSyncExternalStore(subscribe, anyOpen, anyOpen);
