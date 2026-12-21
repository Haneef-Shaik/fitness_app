import { render, screen } from '@testing-library/react-native';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { Field } from '../Field';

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

const theme = createTheme(momentum, 'light', 'ios');

async function renderInput(props: Partial<React.ComponentProps<typeof Field>> = {}) {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(
    <ThemeProvider store={store}>
      <Field label="Name" testID="input" {...props} />
    </ThemeProvider>,
  );
  const input = screen.getByTestId('input');
  return {
    flat: StyleSheet.flatten(input.props.style),
    native: input.props.allowFontScaling as boolean | undefined,
  };
}

describe('Field typography', () => {
  afterEach(() => {
    setCurrentLocale(undefined);
    jest
      .mocked(useWindowDimensions)
      .mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale: 1 });
  });

  it('sets typed English in the Latin body style', async () => {
    setCurrentLocale('en');
    const { flat } = await renderInput();
    expect(flat).toMatchObject(theme.typography.body);
  });

  it('sets typed Hindi in the Devanagari body style, so matras are not clipped', async () => {
    setCurrentLocale('hi');
    const { flat } = await renderInput();
    expect(flat).toMatchObject(theme.devanagariTypography.body);
  });

  it('scales typed text with the system text size, size and line height together', async () => {
    jest
      .mocked(useWindowDimensions)
      .mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale: 2 });
    setCurrentLocale('hi');
    const { flat, native } = await renderInput();
    const { fontSize, lineHeight } = theme.devanagariTypography.body;
    expect(native).toBe(false);
    expect(flat).toMatchObject({ fontSize: fontSize * 2, lineHeight: lineHeight * 2 });
  });

  it('honours a caller cap, and no scaling when the caller turns font scaling off, as AppText does', async () => {
    jest
      .mocked(useWindowDimensions)
      .mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale: 2 });
    setCurrentLocale('en');
    const capped = await renderInput({ maxFontSizeMultiplier: 1.25 });
    expect(capped.flat.fontSize).toBe(theme.typography.body.fontSize * 1.25);
    screen.unmount();
    const fixed = await renderInput({ allowFontScaling: false });
    expect(fixed.flat.fontSize).toBe(theme.typography.body.fontSize);
    expect(fixed.native).toBe(false);
  });
});

describe('Field leading icon', () => {
  it('draws the leading node inside the left end and keeps the typed text clear of it', async () => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    const { flat } = await renderInput({ leading: <Text testID="lead">@</Text> });
    expect(screen.getByTestId('lead', { includeHiddenElements: true })).toBeTruthy();
    expect(flat.paddingLeft).toBe(theme.spacing.lg + theme.dimensions.icon + theme.spacing.md);
  });

  it('keeps the visible label, so the field is still named when it has a leading icon', async () => {
    await renderInput({ leading: null });
    expect(screen.getByText('Name')).toBeTruthy();
  });
});
