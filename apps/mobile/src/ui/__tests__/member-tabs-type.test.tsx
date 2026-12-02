import { render } from '@testing-library/react-native';
import { useWindowDimensions } from 'react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import MemberTabs from '@/app/(member)/_layout';

const tabsProps: { screenOptions?: Record<string, unknown> }[] = [];
jest.mock('expo-router', () => {
  const Tabs = (props: { screenOptions?: Record<string, unknown> }) => { tabsProps.push(props); return null; };
  Tabs.Screen = () => null;
  return { Tabs };
});
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}),
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true, default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 2 })),
}));

const theme = createTheme(momentum, 'light', 'ios');

async function tabOptions() {
  tabsProps.length = 0;
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(<ThemeProvider store={store}><MemberTabs /></ThemeProvider>);
  const options = tabsProps.at(-1)?.screenOptions;
  if (!options) throw new Error('Tabs did not render');
  return options;
}

describe('member tab labels', () => {
  afterEach(() => {
    setCurrentLocale(undefined);
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale: 2 });
  });

  it('scale with the system text size through the theme, not native Android scaling', async () => {
    setCurrentLocale('en');
    const options = await tabOptions();
    const { fontSize, lineHeight } = theme.typography.caption;
    expect(options.tabBarAllowFontScaling).toBe(false);
    expect(options.tabBarLabelStyle).toMatchObject({ fontSize: fontSize * 2, lineHeight: lineHeight * 2 });
  });

  it('use the Devanagari face and line box in Hindi', async () => {
    jest.mocked(useWindowDimensions).mockReturnValue({ width: 411, height: 914, scale: 2.625, fontScale: 1 });
    setCurrentLocale('hi');
    const options = await tabOptions();
    expect(options.tabBarLabelStyle).toMatchObject(theme.devanagariTypography.caption);
  });
});
