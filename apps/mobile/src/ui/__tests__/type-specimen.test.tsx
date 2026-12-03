import { render, screen } from '@testing-library/react-native';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { fontFiles, typeScale } from '@/theme/tokens';
import { SPECIMEN_SAMPLES, TypeSpecimen } from '../TypeSpecimen';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));

const theme = createTheme(momentum, 'light', 'ios');
const scaleNames = Object.keys(typeScale) as (keyof typeof typeScale)[];
const wordVariants = scaleNames.filter((name) => typeScale[name].role === 'words');
const figureVariants = scaleNames.filter((name) => typeScale[name].role === 'figures');

function setFontScale(fontScale: number) {
  jest
    .mocked(useWindowDimensions)
    .mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale });
}

async function renderSpecimen() {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(
    <ThemeProvider store={store}>
      <TypeSpecimen />
    </ThemeProvider>,
  );
}

function sample(testID: string) {
  const node = screen.getByTestId(testID);
  return {
    flat: StyleSheet.flatten(node.props.style),
    native: node.props.allowFontScaling as boolean | undefined,
  };
}

describe('TypeSpecimen (box 3 capture screen)', () => {
  beforeEach(() => setFontScale(1));
  afterEach(() => setCurrentLocale(undefined));

  // The app locale must not decide which script a specimen row uses, so both locales are run.
  it.each(
    (['en', 'hi'] as const).flatMap((locale) =>
      wordVariants.map((variant) => [variant, locale] as const),
    ),
  )(
    "sets %s in English and in Hindi with each script's theme style when the app locale is %s",
    async (variant, locale) => {
      setCurrentLocale(locale);
      await renderSpecimen();
      const english = sample(`specimen-en-${variant}`);
      const hindi = sample(`specimen-hi-${variant}`);
      expect(english.flat).toMatchObject(theme.typography[variant]);
      expect(hindi.flat).toMatchObject(theme.devanagariTypography[variant]);
      expect(Object.values(fontFiles.devanagari)).toContain(hindi.flat.fontFamily);
      expect([english.native, hindi.native]).toEqual([false, false]);
    },
  );

  it.each(figureVariants)('sets %s figures in the figure face', async (variant) => {
    setCurrentLocale('en');
    await renderSpecimen();
    const figures = sample(`specimen-figures-${variant}`);
    expect(figures.flat).toMatchObject(theme.typography[variant]);
    expect(figures.flat.fontFamily).toBe(fontFiles.figures['700']);
  });

  // Font identity (verifier, attempt 2): a one-word sample per step stays on one line even at 200%,
  // so edge-ink.py can compare its ink width with the width the bundled face gives that word.
  it('sets a one-word identity sample per step, in its script and face, for the font check', async () => {
    setCurrentLocale('hi');
    await renderSpecimen();
    for (const variant of wordVariants) {
      const english = screen.getByTestId(`specimen-id-en-${variant}`);
      const hindi = screen.getByTestId(`specimen-id-hi-${variant}`);
      expect(english).toHaveTextContent(SPECIMEN_SAMPLES.identity.en);
      expect(hindi).toHaveTextContent(SPECIMEN_SAMPLES.identity.hi);
      expect(StyleSheet.flatten(english.props.style)).toMatchObject(theme.typography[variant]);
      expect(StyleSheet.flatten(hindi.props.style)).toMatchObject(
        theme.devanagariTypography[variant],
      );
    }
    for (const variant of figureVariants) {
      const figures = screen.getByTestId(`specimen-id-figures-${variant}`);
      expect(figures).toHaveTextContent(SPECIMEN_SAMPLES.identity.figures);
      expect(StyleSheet.flatten(figures.props.style)).toMatchObject(theme.typography[variant]);
    }
    expect(SPECIMEN_SAMPLES.identity.en).toBe(t('cancel', 'en'));
    expect(SPECIMEN_SAMPLES.identity.hi).toBe(t('cancel', 'hi'));
  });

  it('labels each capture with the system text size and the rendered sizes of both scripts', async () => {
    setFontScale(2);
    setCurrentLocale('en');
    await renderSpecimen();
    expect(screen.getByTestId('specimen-font-scale')).toHaveTextContent('fontScale 2');
    const latin = theme.typography.titleLarge;
    const hindi = theme.devanagariTypography.titleLarge;
    expect(screen.getByTestId('specimen-label-titleLarge')).toHaveTextContent(
      `titleLarge en ${latin.fontSize * 2}/${latin.lineHeight * 2} · hi ${hindi.fontSize * 2}/${hindi.lineHeight * 2}`,
    );
    expect(screen.getByTestId('specimen-label-numberHero')).toHaveTextContent('numberHero 112/120');
  });

  it('uses catalogue text with Latin descenders and Devanagari matras, conjuncts and marks', () => {
    const english = [SPECIMEN_SAMPLES.short.en, SPECIMEN_SAMPLES.long.en].join(' ');
    const hindi = [SPECIMEN_SAMPLES.short.hi, SPECIMEN_SAMPLES.long.hi].join(' ');
    expect(english).toMatch(/[gjpqy]/);
    expect(english).toMatch(/[A-Z]/);
    // below-base ृ, stacked द्द, chandrabindu ँ, reph/र्, above-base े and ी
    for (const mark of ['ृ', 'द्द', 'ँ', 'र्', 'े', 'ी']) expect(hindi).toContain(mark);
  });
});
