import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { createTheme } from '@/theme/theme';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { momentum } from '@/theme/themes/momentum';
import { fontFiles } from '@/theme/tokens';
import { AppText } from '../AppText';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));

// jest-expo runs as iOS; the provider builds the same theme for the same platform and scheme.
const theme = createTheme(momentum, 'light', 'ios');

function setFontScale(fontScale: number) {
  jest
    .mocked(useWindowDimensions)
    .mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale });
}

async function renderText(element: React.ReactElement) {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(<ThemeProvider store={store}>{element}</ThemeProvider>);
  const text = screen.getByTestId('sample');
  return {
    flat: StyleSheet.flatten(text.props.style),
    native: text.props.allowFontScaling as boolean | undefined,
  };
}

describe('AppText', () => {
  beforeEach(() => setFontScale(1));
  afterEach(() => setCurrentLocale(undefined));

  it('renders English text in the Latin style at 100% text', async () => {
    setCurrentLocale('en');
    const { flat } = await renderText(
      <AppText testID="sample" variant="displayLarge">
        x
      </AppText>,
    );
    expect(flat).toMatchObject(theme.typography.displayLarge);
  });

  it('renders Hindi text in the Devanagari style and line box from the theme', async () => {
    setCurrentLocale('hi');
    const { flat } = await renderText(
      <AppText testID="sample" variant="title">
        x
      </AppText>,
    );
    expect(flat).toMatchObject(theme.devanagariTypography.title);
    expect(flat.fontFamily).toBe(fontFiles.devanagari['700']);
  });

  it('keeps figures in the figure face in Hindi', async () => {
    setCurrentLocale('hi');
    const { flat } = await renderText(
      <AppText testID="sample" variant="numberHero">
        142
      </AppText>,
    );
    expect(flat.fontFamily).toBe(fontFiles.figures['700']);
    expect(flat.fontSize).toBe(112);
  });

  it('changes script with its text: on a language change the style follows when the screen re-renders the text, not before', async () => {
    setCurrentLocale('en');
    const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
    await store.hydrate();
    const view = () => (
      <ThemeProvider store={store}>
        <AppText testID="sample" variant="bodyLarge">
          {t('cancel')}
        </AppText>
      </ThemeProvider>
    );
    const { rerender } = render(view());
    act(() => setCurrentLocale('hi'));
    // The screen has not re-rendered, so the text is still English: it keeps the Latin style.
    expect(screen.getByTestId('sample').props.children).toBe(t('cancel', 'en'));
    expect(StyleSheet.flatten(screen.getByTestId('sample').props.style).fontFamily).toBe(
      fontFiles.words['400'],
    );
    rerender(view());
    expect(screen.getByTestId('sample').props.children).toBe(t('cancel', 'hi'));
    expect(StyleSheet.flatten(screen.getByTestId('sample').props.style)).toMatchObject(
      theme.devanagariTypography.bodyLarge,
    );
  });

  it('lets a caller set the language of one run of text, whatever the app locale', async () => {
    setCurrentLocale('en');
    const { flat } = await renderText(
      <AppText testID="sample" lang="hi" variant="bodyLarge">
        x
      </AppText>,
    );
    expect(flat).toMatchObject(theme.devanagariTypography.bodyLarge);
  });

  it('applies the tone colour and lets an explicit style win', async () => {
    setCurrentLocale('en');
    const { flat } = await renderText(
      <AppText testID="sample" tone="error" style={{ textAlign: 'center' }}>
        x
      </AppText>,
    );
    expect(flat).toMatchObject({
      ...theme.typography.body,
      color: theme.colors.error,
      textAlign: 'center',
    });
  });

  it('follows a change of system text size while the app is running', async () => {
    setCurrentLocale('en');
    const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
    await store.hydrate();
    const tree = () => (
      <ThemeProvider store={store}>
        <AppText testID="sample" variant="body">
          x
        </AppText>
      </ThemeProvider>
    );
    const view = render(tree());
    expect(StyleSheet.flatten(screen.getByTestId('sample').props.style).fontSize).toBe(
      theme.typography.body.fontSize,
    );
    setFontScale(1.5);
    view.rerender(tree());
    expect(StyleSheet.flatten(screen.getByTestId('sample').props.style).fontSize).toBe(
      theme.typography.body.fontSize * 1.5,
    );
  });

  it('stops body text at its 200% cap when the system asks for more (iOS accessibility sizes)', async () => {
    setFontScale(3.1);
    setCurrentLocale('en');
    const { flat } = await renderText(
      <AppText testID="sample" variant="body">
        x
      </AppText>,
    );
    expect(flat).toMatchObject({
      fontSize: theme.typography.body.fontSize * 2,
      lineHeight: theme.typography.body.lineHeight * 2,
    });
  });

  describe('at 200% system text', () => {
    beforeEach(() => setFontScale(2));

    it('scales size and line height together itself instead of through native scaling', async () => {
      setCurrentLocale('hi');
      const { flat, native } = await renderText(
        <AppText testID="sample" variant="title">
          x
        </AppText>,
      );
      const { fontSize, lineHeight } = theme.devanagariTypography.title;
      expect(native).toBe(false);
      expect(flat).toMatchObject({ fontSize: fontSize * 2, lineHeight: lineHeight * 2 });
    });

    it('doubles body text and holds hero figures at their cap', async () => {
      setCurrentLocale('en');
      const body = await renderText(
        <AppText testID="sample" variant="body">
          x
        </AppText>,
      );
      expect(body.flat).toMatchObject({
        fontSize: theme.typography.body.fontSize * 2,
        lineHeight: theme.typography.body.lineHeight * 2,
      });
      screen.unmount();
      const hero = await renderText(
        <AppText testID="sample" variant="numberHero">
          142
        </AppText>,
      );
      expect(hero.flat).toMatchObject({ fontSize: 112, lineHeight: 120 });
    });

    it('honours a caller cap, and no scaling when the caller turns font scaling off', async () => {
      setCurrentLocale('en');
      const capped = await renderText(
        <AppText testID="sample" variant="body" maxFontSizeMultiplier={1.25}>
          x
        </AppText>,
      );
      expect(capped.flat.fontSize).toBe(theme.typography.body.fontSize * 1.25);
      screen.unmount();
      const fixed = await renderText(
        <AppText testID="sample" variant="body" allowFontScaling={false}>
          x
        </AppText>,
      );
      expect(fixed.flat.fontSize).toBe(theme.typography.body.fontSize);
      expect(fixed.native).toBe(false);
    });
  });
});
