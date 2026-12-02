import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { Field } from '../Field';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}),
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

const theme = createTheme(momentum, 'light', 'ios');

async function renderInput() {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(<ThemeProvider store={store}><Field label="Name" testID="input" /></ThemeProvider>);
  const input = screen.getByTestId('input');
  return { flat: StyleSheet.flatten(input.props.style), cap: input.props.maxFontSizeMultiplier as number | undefined };
}

describe('Field typography', () => {
  afterEach(() => setCurrentLocale(undefined));

  it('sets typed English in the Latin body style with the body scaling cap', async () => {
    setCurrentLocale('en');
    const { flat, cap } = await renderInput();
    expect(flat).toMatchObject(theme.typography.body);
    expect(cap).toBe(theme.maxFontSizeMultiplier.body);
  });

  it('sets typed Hindi in the Devanagari body style, so matras are not clipped', async () => {
    setCurrentLocale('hi');
    const { flat, cap } = await renderInput();
    expect(flat).toMatchObject(theme.devanagariTypography.body);
    expect(cap).toBe(theme.maxFontSizeMultiplier.body);
  });
});
