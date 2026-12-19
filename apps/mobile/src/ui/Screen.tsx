import { useEffect, useRef, type PropsWithChildren } from 'react';
import {
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { revealDelta, useKeyboardHeight } from './keyboard';

/** Waits for the room under the content to be laid out before the focused input is scrolled into view. */
const REVEAL_AFTER_MS = 32;

export function Screen({
  children,
  fill = false,
  inset = 'lg',
}: PropsWithChildren<{ fill?: boolean; inset?: 'lg' | 'xl' }>) {
  const { theme } = useTheme();
  const scroller = useRef<ScrollView>(null);
  const offset = useRef(0);
  const keyboard = useKeyboardHeight();
  const { bottom } = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  // The window is not resized by the keyboard (edge-to-edge): the content gets room as tall as the part of the keyboard that is
  // not already the system bar, so the lowest input and its button can be scrolled above it.
  const room = Math.max(0, keyboard - bottom);
  // One step of room for the control under the input (its button, or the next field's label).
  const margin = theme.spacing.section + theme.dimensions.touchTarget;
  useEffect(() => {
    if (keyboard === 0) return undefined;
    const timer = setTimeout(() => {
      const focused = TextInput.State.currentlyFocusedInput?.();
      focused?.measureInWindow((_x, y, _width, height) => {
        const delta = revealDelta({ top: y, bottom: y + height }, windowHeight - keyboard, margin);
        if (delta > 0) scroller.current?.scrollTo({ y: offset.current + delta, animated: true });
      });
    }, REVEAL_AFTER_MS);
    return () => clearTimeout(timer);
  }, [keyboard, windowHeight, margin]);
  const track = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.y;
  };
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      edges={['top', 'right', 'bottom', 'left']}
    >
      <ScrollView
        ref={scroller}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: room }}
        keyboardShouldPersistTaps="handled"
        onScroll={track}
        scrollEventThrottle={16}
      >
        <View
          style={{
            width: '100%',
            maxWidth: theme.dimensions.contentMaxWidth,
            alignSelf: 'center',
            flexGrow: fill ? 1 : 0,
            padding: theme.spacing[inset],
            paddingBottom: theme.spacing.section,
            gap: theme.spacing.xl,
          }}
        >
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
