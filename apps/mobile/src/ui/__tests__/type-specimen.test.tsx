import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { fontFiles, typeScale } from '@/theme/tokens';
import { SPECIMEN_SAMPLES, TypeSpecimen, isTypeSpecimenBuild } from '../TypeSpecimen';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

const theme = createTheme(momentum, 'light', 'ios');
const scaleNames = Object.keys(typeScale) as (keyof typeof typeScale)[];
const wordVariants = scaleNames.filter((name) => typeScale[name].role === 'words');
const figureVariants = scaleNames.filter((name) => typeScale[name].role === 'figures');

async function renderSpecimen() {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(<ThemeProvider store={store}><TypeSpecimen /></ThemeProvider>);
}

function sample(testID: string) {
  const node = screen.getByTestId(testID);
  return { flat: StyleSheet.flatten(node.props.style), cap: node.props.maxFontSizeMultiplier as number, text: node.props.children as string };
}

describe('TypeSpecimen (box 3 capture screen)', () => {
  // The app locale must not decide which script a specimen row uses.
  afterEach(() => setCurrentLocale(undefined));

  it.each(wordVariants)('sets %s in English and in Hindi with each script\'s theme style and cap', async (variant) => {
    setCurrentLocale('hi');
    await renderSpecimen();
    const english = sample(`specimen-en-${variant}`);
    const hindi = sample(`specimen-hi-${variant}`);
    expect(english.flat).toMatchObject(theme.typography[variant]);
    expect(hindi.flat).toMatchObject(theme.devanagariTypography[variant]);
    expect(Object.values(fontFiles.devanagari)).toContain(hindi.flat.fontFamily);
    expect([english.cap, hindi.cap]).toEqual([theme.maxFontSizeMultiplier[variant], theme.maxFontSizeMultiplier[variant]]);
  });

  it.each(figureVariants)('sets %s figures in the figure face with its cap', async (variant) => {
    setCurrentLocale('en');
    await renderSpecimen();
    const figures = sample(`specimen-figures-${variant}`);
    expect(figures.flat).toMatchObject(theme.typography[variant]);
    expect(figures.flat.fontFamily).toBe(fontFiles.figures['700']);
    expect(figures.cap).toBe(theme.maxFontSizeMultiplier[variant]);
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

describe('isTypeSpecimenBuild', () => {
  it('is off unless the build sets EXPO_PUBLIC_TYPE_SPECIMEN to exactly 1', () => {
    expect(isTypeSpecimenBuild(undefined)).toBe(false);
    expect(isTypeSpecimenBuild('')).toBe(false);
    expect(isTypeSpecimenBuild('true')).toBe(false);
    expect(isTypeSpecimenBuild('0')).toBe(false);
    expect(isTypeSpecimenBuild('1')).toBe(true);
  });
});
