import { Platform } from 'react-native';
import { spaceKey } from '../space-key';

const handler = (onPress: () => void) =>
  (spaceKey(onPress) as { onKeyDownCapture?: (event: object) => void }).onKeyDownCapture;

describe('the Space key on a checkbox or radio button', () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });

  it('presses it in a browser, and does not scroll the page', () => {
    Platform.OS = 'web';
    const onPress = jest.fn();
    const preventDefault = jest.fn();
    handler(onPress)?.({ key: ' ', preventDefault });
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    handler(onPress)?.({ key: 'Enter', preventDefault }); // Pressable answers Enter itself
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('adds nothing on a phone', () => {
    expect(spaceKey(jest.fn())).toEqual({});
  });
});
