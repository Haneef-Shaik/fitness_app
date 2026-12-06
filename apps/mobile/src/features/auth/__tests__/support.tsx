import { act, render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { ThemeProvider, type ColorScheme } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';

/**
 * Renders a screen in a colour scheme, as the app's theme provider would. A test file using it must mock Reanimated with
 * DS-3's fake, because Jest has no worklets runtime:
 *   jest.mock('react-native-reanimated', () => jest.requireActual('@/motion/__tests__/reanimated-fake'));
 * and the safe-area module with its own Jest mock.
 */
export async function renderThemed(ui: ReactElement, scheme: ColorScheme = 'dark') {
  const store = createPreferenceStore({ getItem: async () => scheme, setItem: async () => {} });
  await store.hydrate();
  const result = render(<ThemeProvider store={store}>{ui}</ThemeProvider>);
  await act(async () => {});
  return result;
}

/** Lets pending promises settle (a mocked server call and the state change it causes). */
export const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** A key-value store in memory, shaped like the device's encrypted store. */
export function memoryStore() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: async (key: string) => kept.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      kept.set(key, value);
    },
    removeItem: async (key: string) => {
      kept.delete(key);
    },
  };
}

export const OWNER = '00000000-0000-4000-8000-000000000001';
