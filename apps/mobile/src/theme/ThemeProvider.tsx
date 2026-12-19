import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';
import { Platform, useColorScheme, useWindowDimensions } from 'react-native';

import { createPreferenceStore, type PreferenceStore } from './preference-store';
import { createTheme, resolveColorScheme, type AppTheme } from './theme';
import { momentum } from './themes/momentum';
import type { ThemeDefinition, ThemePreference } from './types';

interface ThemeContextValue {
  readonly theme: AppTheme;
  /** The system text size (1 = 100%). Text components scale with it through `textStyleFor`. */
  readonly fontScale: number;
  readonly preference: ThemePreference;
  readonly hydrated: boolean;
  readonly storageError: 'read' | 'write' | null;
  readonly setPreference: (value: ThemePreference) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * The text size to render at. A journey build (scripts/journeys/build-apk.mjs --font-scale 2) sets
 * EXPO_PUBLIC_JOURNEY_FONT_SCALE so the 200% text check (QA-3) can run on a phone whose text size the test cannot change
 * (a shared phone: no permission or setting is touched). Every other build leaves it unset and follows the system size.
 */
export function resolveFontScale(system: number, override: string | undefined): number {
  const forced = Number(override);
  return Number.isFinite(forced) && forced >= 1 && forced <= 3 ? forced : system;
}
const JOURNEY_FONT_SCALE = process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE;

export function ThemeProvider({
  children,
  definition = momentum,
  store: providedStore,
}: PropsWithChildren<{ definition?: ThemeDefinition; store?: PreferenceStore }>) {
  const [store] = useState(() => providedStore ?? createPreferenceStore(AsyncStorage));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const systemScheme = useColorScheme();
  const { fontScale: systemFontScale } = useWindowDimensions();
  const fontScale = resolveFontScale(systemFontScale, JOURNEY_FONT_SCALE);
  const scheme = resolveColorScheme(
    snapshot.preference,
    systemScheme === 'dark' ? 'dark' : 'light',
  );
  const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
  const theme = useMemo(
    () => createTheme(definition, scheme, platform),
    [definition, scheme, platform],
  );

  useEffect(() => {
    void store.hydrate();
  }, [store]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      fontScale,
      preference: snapshot.preference,
      hydrated: snapshot.hydrated,
      storageError: snapshot.error,
      setPreference: store.setPreference,
    }),
    [theme, fontScale, snapshot, store],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}
