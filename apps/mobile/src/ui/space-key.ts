import { Platform } from 'react-native';

interface KeyEvent {
  key: string;
  preventDefault: () => void;
}

/**
 * In a browser the Space key works a checkbox or a radio button. react-native-web's Pressable answers Space only for a button, so
 * those controls spread this. Nothing on a phone, where the system does it.
 */
export function spaceKey(onPress: () => void): object {
  if (Platform.OS !== 'web') return {};
  return {
    onKeyDownCapture: (event: KeyEvent) => {
      if (event.key !== ' ') return;
      event.preventDefault(); // or the page scrolls
      onPress();
    },
  };
}
