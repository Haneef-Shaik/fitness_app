/**
 * The Cookie12 export is the Today hero's faint backdrop (8% of the ink). A badge uses the same shape as its
 * fill, so it must be drawn solid: at 8% the logger's badge and the gym card's icon could not be seen.
 */
import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SvgXml } from 'react-native-svg';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { MomentumAsset } from '../MomentumAsset';
import { ShapeBadge } from '../ShapeBadge';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

async function xmlOf(element: ReactElement): Promise<string> {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(<ThemeProvider store={store}>{element}</ThemeProvider>);
  return screen.UNSAFE_getByType(SvgXml).props.xml as string;
}

describe('ShapeBadge fill', () => {
  it.each(['cookie12', 'cookie9', 'clover4'] as const)(
    'draws the %s shape solid',
    async (shape) => {
      expect(await xmlOf(<ShapeBadge icon="star" shape={shape} />)).not.toContain('opacity=');
    },
  );

  it('leaves the backdrop asset itself faint', async () => {
    expect(await xmlOf(<MomentumAsset name="imgCookie12" />)).toContain('opacity="0.08"');
  });
});
