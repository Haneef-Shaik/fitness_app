import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/theme';
import type { Exercise } from '@fitlog/domain';
import { roleMap } from './body-map-model';
import { bodyOutlines } from './outlines.generated';
import type { BodyView, RegionId } from './regions';

/** How strongly the rest of the body shows behind the worked muscles. */
const RESTING_OPACITY = 0.18;

/** The side of the body with more of the worked muscles on it. */
function sideOf(regions: readonly string[]): BodyView {
  const back = regions.filter((r) => r.startsWith('back:')).length;
  return back * 2 > regions.length ? 'back' : 'front';
}

/**
 * A small body with the muscles of a workout filled in, for the workout card. Decoration: the card's title says the same in words,
 * so a screen reader passes over it. Nothing is drawn when none of the muscles has an outline.
 */
export function FocusFigure({
  exercises,
  on,
}: {
  exercises: readonly Pick<Exercise, 'primaryMuscles'>[];
  on: 'accent' | 'tonal';
}) {
  const { theme } = useTheme();
  const { levels } = roleMap(
    exercises.flatMap((e) => e.primaryMuscles),
    [],
  );
  const regions = Object.keys(levels);
  if (regions.length === 0) return null;
  const side = sideOf(regions);
  const outline = bodyOutlines[side];
  const [, , width, height] = outline.viewBox.split(' ').map(Number);
  const lit = (slug: string) => levels[`${side}:${slug}` as RegionId] !== undefined;
  const ink = on === 'accent' ? theme.colors.onPrimaryContainer : theme.colors.onSecondaryContainer;
  const paths = [
    ...Object.entries(outline.base),
    ...Object.entries(outline.overlays).filter(([slug]) => lit(slug)),
  ];
  return (
    <View
      testID="focus-figure"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      aria-hidden
      style={{ width: theme.dimensions.heroArt, aspectRatio: width! / height! }}
    >
      <Svg width="100%" height="100%" viewBox={outline.viewBox}>
        {paths.map(([slug, d]) => (
          <Path key={slug} d={d} fill={ink} fillOpacity={lit(slug) ? 1 : RESTING_OPACITY} />
        ))}
      </Svg>
    </View>
  );
}
