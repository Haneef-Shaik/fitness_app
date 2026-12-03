import { contrastRatio } from '@/theme/contrast';
import { momentum } from '@/theme/themes/momentum';
import type { ColorRole } from '@/theme/roles';
import { momentumAssetRoles, type MomentumAssetName } from '../momentum-assets';

/**
 * DS-1 review follow-up (2 Dec 2026). Each asset's default role is chosen to match its Figma fill, so it
 * is legible only on the backdrop the design draws it on. This pins that backdrop for every bundled asset
 * and measures the pair in both schemes against the 3:1 non-text bar (WCAG 2.2 SC 1.4.11).
 *
 * Backdrops are read from Figma page 02, Today in Dark (7-101) and Light (11-420), archived in
 * docs/figma-archive/png/02/, and from the member tab bar and headers on the same page:
 * - hero art on the lime hero card: Cookie12, Cookie9, Clover4, Sunny on `primaryContainer`;
 *   the barbell (FitnessCenter) on Cookie9, and the gymnast (SportsGymnastics) on Clover4;
 * - the Start workout button: PlayArrowFill on the `onPrimaryContainer` button;
 * - a logged day in the week strip: Check on `primary`;
 * - "This week's win": TrophyFill on its `primary` badge;
 * - the selected tab: IconHomeFill on its `secondaryContainer` pill. Other tab and gym tab icons sit
 *   on the `surfaceContainer` bar, and header and list icons on `surface`.
 *
 * `satisfies Record<MomentumAssetName, …>` makes a new asset fail to compile until its backdrop is
 * recorded here.
 */
const backdrops = {
  imgNotifications: 'surface',
  imgCookie12: 'primaryContainer',
  imgPlayArrowFill: 'onPrimaryContainer',
  imgCookie9: 'primaryContainer',
  imgFitnessCenter: 'onPrimaryContainer',
  imgClover4: 'primaryContainer',
  imgSportsGymnastics: 'surface',
  imgSunny: 'primaryContainer',
  imgCheck: 'primary',
  imgTrophyFill: 'primary',
  imgIconHomeFill: 'secondaryContainer',
  imgIconExercise: 'surfaceContainer',
  imgIconRestaurant: 'surfaceContainer',
  imgIconMonitoring: 'surfaceContainer',
  imgIconCardMembership: 'surfaceContainer',
  imgHistory: 'surface',
  imgRemove: 'surface',
  imgAdd: 'surface',
  imgCalendarMonth: 'surface',
  imgSearch: 'surface',
  imgIconHome: 'surfaceContainer',
  imgGymGroups: 'surfaceContainer',
  imgGymRupee: 'surfaceContainer',
  imgGymVisits: 'surfaceContainer',
  imgGymMore: 'surfaceContainer',
  imgArrowBack: 'surface',
} as const satisfies Record<MomentumAssetName, ColorRole>;

/**
 * Light-mode hero art that the approved design draws below 3:1: the cream Clover4 shape on the lime
 * hero, and the lime gymnast on that cream shape (Figma 11-420). Both are decoration inside the hero
 * card, which carries its meaning in text, so SC 1.4.11 does not apply. They are pinned at their
 * measured ratio so that a palette or role change is seen. Any other asset below 3:1 fails.
 */
const decorativeGaps: readonly {
  scheme: 'dark' | 'light';
  name: MomentumAssetName;
  measured: number;
}[] = [
  { scheme: 'light', name: 'imgClover4', measured: 1.16 },
  { scheme: 'light', name: 'imgSportsGymnastics', measured: 1.16 },
];

const NON_TEXT = 3;
const names = Object.keys(backdrops) as MomentumAssetName[];
const isGap = (scheme: string, name: MomentumAssetName) =>
  decorativeGaps.some((gap) => gap.scheme === scheme && gap.name === name);
const cases = (['dark', 'light'] as const).flatMap((scheme) =>
  names
    .filter((name) => !isGap(scheme, name))
    .map((name) => ({ scheme, name, role: momentumAssetRoles[name], backdrop: backdrops[name] })),
);

describe('bundled Momentum assets on the backdrop the design draws them on', () => {
  it.each(cases)('$scheme · $name ($role) on $backdrop ≥ 3:1', ({ scheme, role, backdrop }) => {
    const colors = momentum.colors[scheme];
    expect(contrastRatio(colors[role], colors[backdrop])).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it.each(decorativeGaps)(
    'pins the decorative gap: $scheme $name ≈ $measured:1',
    ({ scheme, name, measured }) => {
      const colors = momentum.colors[scheme];
      const ratio = contrastRatio(colors[momentumAssetRoles[name]], colors[backdrops[name]]);
      expect(ratio).toBeCloseTo(measured, 2);
      expect(ratio).toBeLessThan(NON_TEXT);
    },
  );

  it('allows a decorative gap only for the recorded hero art, in Light', () => {
    expect(decorativeGaps.map(({ scheme, name }) => `${scheme}.${name}`)).toEqual([
      'light.imgClover4',
      'light.imgSportsGymnastics',
    ]);
  });

  it('never paints a glyph in the light lime except on a darker backdrop', () => {
    const light = momentum.colors.light;
    for (const name of names) {
      if (momentumAssetRoles[name] !== 'primaryContainer' || isGap('light', name)) continue;
      expect(contrastRatio(light.primaryContainer, light[backdrops[name]])).toBeGreaterThanOrEqual(
        NON_TEXT,
      );
    }
  });
});
