import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  useWindowDimensions,
  type KeyboardEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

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

/** The height of the soft keyboard while it is open, 0 otherwise. Android leaves out the system bar under it; iOS counts it in. */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener(SHOW, (event: KeyboardEvent) =>
      // A floating keyboard can be reported shorter than the system bar, which Android gives as a height below zero.
      setHeight(Math.max(0, event.endCoordinates.height)),
    );
    const hidden = Keyboard.addListener(HIDE, () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/** Waits for the room under the content to be laid out before the focused input is scrolled into view. */
const REVEAL_AFTER_MS = 32;

/**
 * Keeps the focused input and the control under it clear of the soft keyboard in a scroll view (QA-3). The window is not
 * resized by the keyboard (edge-to-edge), so the content gets room as tall as the part of the keyboard that is not already the
 * system bar, and the focused input is scrolled above the keyboard once that room is laid out. Spread `scrollProps` on the
 * ScrollView and add `bottomRoom` to the bottom padding of its content. `foot` is the height of anything that sits on the
 * keyboard, which hides an input just as the keyboard does.
 */
export function useKeyboardScroll(foot = 0) {
  const { theme } = useTheme();
  const scroller = useRef<ScrollView>(null);
  const offset = useRef(0);
  const keyboard = useKeyboardHeight();
  const { bottom } = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  // The keyboard above the system bar, and all it covers from the window's lower edge, whichever of the two is reported.
  const bottomRoom = Platform.OS === 'android' ? keyboard : Math.max(0, keyboard - bottom);
  const covered = Platform.OS === 'android' && keyboard > 0 ? keyboard + bottom : keyboard;
  // One step of room for the control under the input (its button, or the next field's label).
  const margin = theme.spacing.section + theme.dimensions.touchTarget;
  // The input the last reveal looked at, so a tap that moves the focus to another field with the keyboard still open is
  // revealed too, while a scroll gesture with the same field focused is left alone.
  const revealed = useRef<unknown>(null);
  const reveal = useCallback(() => {
    const focused = TextInput.State.currentlyFocusedInput?.();
    revealed.current = focused ?? null;
    focused?.measureInWindow((_x, y, _width, height) => {
      const delta = revealDelta(
        { top: y, bottom: y + height },
        windowHeight - covered - foot,
        margin,
      );
      if (delta > 0) scroller.current?.scrollTo({ y: offset.current + delta, animated: true });
    });
  }, [covered, foot, windowHeight, margin]);
  useEffect(() => {
    if (keyboard === 0) {
      revealed.current = null;
      return undefined;
    }
    const timer = setTimeout(reveal, REVEAL_AFTER_MS);
    return () => clearTimeout(timer);
  }, [keyboard, reveal]);
  const afterTouch = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(afterTouch.current), []);
  const scrollProps = {
    ref: scroller,
    keyboardShouldPersistTaps: 'handled' as const,
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = event.nativeEvent.contentOffset.y;
    },
    scrollEventThrottle: 16,
    onTouchEnd: () => {
      if (keyboard === 0) return;
      clearTimeout(afterTouch.current);
      afterTouch.current = setTimeout(() => {
        const focused = TextInput.State.currentlyFocusedInput?.();
        if (focused && focused !== revealed.current) reveal();
      }, REVEAL_AFTER_MS);
    },
  };
  return { scrollProps, bottomRoom };
}
