import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio } from '@/theme/contrast';
import { momentum } from '@/theme/themes/momentum';
import { nativeTabColors } from '../native-tab-colors';

/**
 * The native tab bars (member and gym) must take every colour from Momentum's roles. Without an
 * `indicatorColor` Android draws Material's default lavender pill under the selected tab, which is not
 * a Momentum colour (seen on the DS-1 release capture, 3 Dec 2026). Figma page 02 draws the selected
 * pill in secondaryContainer with its icon in onSecondaryContainer, and the other icons in onSurfaceVariant.
 */
describe.each(['dark', 'light'] as const)('native tab colours · %s', (scheme) => {
  const colors = momentum.colors[scheme];
  const props = nativeTabColors(colors);

  // With four tabs or more Android names only the selected one unless it is told to, and an icon alone has to be guessed.
  it('draws the selected pill and icons in the Figma roles, and the name of every tab', () => {
    expect(props).toEqual({
      backgroundColor: colors.surfaceContainer,
      tintColor: colors.primary,
      indicatorColor: colors.secondaryContainer,
      rippleColor: colors.secondaryContainer,
      iconColor: { default: colors.onSurfaceVariant, selected: colors.onSecondaryContainer },
      labelStyle: {
        default: { color: colors.onSurfaceVariant },
        selected: { color: colors.primary },
      },
      labelVisibilityMode: 'labeled',
    });
  });

  it('keeps every tab name readable on the bar', () => {
    for (const ink of [colors.onSurfaceVariant, colors.primary])
      expect(contrastRatio(ink, colors.surfaceContainer)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the icons at the 3:1 graphics bar on what they sit on', () => {
    expect(
      contrastRatio(colors.onSecondaryContainer, colors.secondaryContainer),
    ).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(colors.onSurfaceVariant, colors.surfaceContainer)).toBeGreaterThanOrEqual(
      3,
    );
  });
});

describe('every native tab bar uses the shared colours', () => {
  it.each(['src/app/(member)/_layout.native.tsx', 'src/app/gym/[gymId]/(tabs)/_layout.native.tsx'])(
    '%s',
    (file) => {
      const source = readFileSync(join(__dirname, '..', '..', '..', file), 'utf8');
      expect(source).toMatch(/<NativeTabs \{\.\.\.nativeTabColors\(theme\.colors\)\}>/);
    },
  );
});
