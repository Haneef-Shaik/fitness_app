import { useEffect, useState } from 'react';
import { Keyboard, Platform, type KeyboardEvent } from 'react-native';

/**
 * How far an input must scroll up to sit clear above the soft keyboard (QA-3). `visibleBottom` is the keyboard's top edge in
 * window coordinates and `margin` is the room kept under the input for the control that follows it. An input too tall to fit
 * above the keyboard with its margin is left alone, so its top never scrolls out of view.
 */
export function revealDelta(
  input: { top: number; bottom: number },
  visibleBottom: number,
  margin: number,
): number {
  if (input.bottom - input.top + margin > visibleBottom) return 0;
  return Math.max(0, input.bottom + margin - visibleBottom);
}

const SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

/** The height of the soft keyboard while it is open, 0 otherwise. */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener(SHOW, (event: KeyboardEvent) =>
      setHeight(event.endCoordinates.height),
    );
    const hidden = Keyboard.addListener(HIDE, () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}
