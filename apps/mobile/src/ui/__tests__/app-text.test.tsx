import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { createTheme } from '@/theme/theme';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { momentum } from '@/theme/themes/momentum';
import { fontFiles } from '@/theme/tokens';
import { AppText } from '../AppText';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}),
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

// jest-expo runs as iOS; the provider builds the same theme for the same platform and scheme.
const theme = createTheme(momentum, 'light', 'ios');

async function renderText(element: React.ReactElement) {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(<ThemeProvider store={store}>{element}</ThemeProvider>);
  const text = screen.getByTestId('sample');
  return { flat: StyleSheet.flatten(text.props.style), cap: text.props.maxFontSizeMultiplier as number | undefined };
}

describe('AppText', () => {
  afterEach(() => setCurrentLocale(undefined));

  it('renders English text in the Latin style with the variant scaling cap', async () => {
    setCurrentLocale('en');
    const { flat, cap } = await renderText(<AppText testID="sample" variant="displayLarge">x</AppText>);
    expect(flat).toMatchObject(theme.typography.displayLarge);
    expect(cap).toBe(theme.maxFontSizeMultiplier.displayLarge);
  });

  it('renders Hindi text in the Devanagari style, line box and cap from the theme', async () => {
    setCurrentLocale('hi');
    const { flat, cap } = await renderText(<AppText testID="sample" variant="title">x</AppText>);
    expect(flat).toMatchObject(theme.devanagariTypography.title);
    expect(flat.fontFamily).toBe(fontFiles.devanagari['700']);
    expect(cap).toBe(theme.maxFontSizeMultiplier.title);
  });

  it('keeps figures in the figure face in Hindi', async () => {
    setCurrentLocale('hi');
    const { flat } = await renderText(<AppText testID="sample" variant="numberHero">142</AppText>);
    expect(flat.fontFamily).toBe(fontFiles.figures['700']);
    expect(flat.fontSize).toBe(112);
  });

  it('lets a caller set the language of one run of text, whatever the app locale', async () => {
    setCurrentLocale('en');
    const { flat } = await renderText(<AppText testID="sample" lang="hi" variant="bodyLarge">x</AppText>);
    expect(flat).toMatchObject(theme.devanagariTypography.bodyLarge);
  });

  it('applies the tone colour and lets an explicit style and cap win', async () => {
    setCurrentLocale('en');
    const { flat, cap } = await renderText(
      <AppText testID="sample" tone="error" maxFontSizeMultiplier={1.2} style={{ textAlign: 'center' }}>x</AppText>,
    );
    expect(flat).toMatchObject({ ...theme.typography.body, color: theme.colors.error, textAlign: 'center' });
    expect(cap).toBe(1.2);
  });
});
