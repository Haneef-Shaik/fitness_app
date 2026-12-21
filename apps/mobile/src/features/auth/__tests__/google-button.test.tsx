import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { googleButtonTheme } from '@/theme/themes/google-brand';
import { GoogleButton } from '../GoogleButton';
import { renderThemed } from './support';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const LABEL = 'Continue with Google';

/** The flattened style of the pressable, as the press state "not pressed" draws it. */
function buttonStyle() {
  const button = screen.getByLabelText(LABEL);
  const style = button.props.style;
  return StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style);
}

describe('the Google button (Google sign-in branding guidelines)', () => {
  it.each(['light', 'dark'] as const)(
    '%s scheme: Google’s own fill, stroke and text colours, never the app accent',
    async (scheme) => {
      await renderThemed(<GoogleButton label={LABEL} onPress={jest.fn()} />, scheme);
      const style = buttonStyle();
      expect(style.backgroundColor).toBe(googleButtonTheme[scheme].fill);
      expect(style.borderColor).toBe(googleButtonTheme[scheme].stroke);
      expect(screen.getByText(LABEL).props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ color: googleButtonTheme[scheme].ink })]),
      );
      expect(screen.getByTestId('google-g-mark')).toBeTruthy();
    },
  );

  it('uses Google’s published light and dark button colours', () => {
    expect(googleButtonTheme.light).toEqual({ fill: '#FFFFFF', stroke: '#747775', ink: '#1F1F1F' });
    expect(googleButtonTheme.dark).toEqual({ fill: '#131314', stroke: '#8E918F', ink: '#E3E3E3' });
  });

  it('is a named button that reports busy while the sheet is open and ignores presses then', async () => {
    const onPress = jest.fn();
    await renderThemed(<GoogleButton label={LABEL} onPress={onPress} loading />);
    const button = screen.getByLabelText(LABEL);
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true });
    fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('calls back on a press when available', async () => {
    const onPress = jest.fn();
    await renderThemed(<GoogleButton label={LABEL} onPress={onPress} />);
    fireEvent.press(screen.getByLabelText(LABEL));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
