/**
 * AP-4: the front and back body with the worked muscles lit. The diagram is one accessible image whose label says the
 * same thing in words, so colour is never the only carrier.
 */
import { Fragment } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { t } from '@/lib/i18n';
import { useTheme, type ThemeColors } from '@/theme';
import { AppText, Card } from '@/ui';
import type { BodyMapData, MapLevel } from './body-map-model';
import { undrawnText } from './body-map-text';
import { bodyOutlines } from './outlines.generated';
import type { BodyView, RegionId } from './regions';

/** Fill strength of each level; the lit outline stays full strength, so a faint region still has a clear edge. */
const LEVEL_OPACITY = { 1: 0.4, 2: 0.68, 3: 1 } as const;
/** In view-box units; the box is 727 wide. */
const STROKE_WIDTH = 4;

export function regionPaint(
  level: 0 | MapLevel,
  colors: Pick<ThemeColors, 'surfaceHighest' | 'outline' | 'primary'>,
) {
  return level === 0
    ? { fill: colors.surfaceHighest, fillOpacity: 1, stroke: colors.outline }
    : { fill: colors.primary, fillOpacity: LEVEL_OPACITY[level], stroke: colors.primary };
}

function Figure({ view, levels }: { view: BodyView; levels: BodyMapData['levels'] }) {
  const { theme } = useTheme();
  const outline = bodyOutlines[view];
  const base = Object.entries(outline.base);
  const overlays = Object.entries(outline.overlays).filter(
    ([slug]) => levels[`${view}:${slug}` as RegionId],
  );
  const [, , width, height] = outline.viewBox.split(' ').map(Number);
  return (
    <View style={{ flex: 1, maxWidth: theme.dimensions.previewMinHeight, gap: theme.spacing.xs }}>
      {/* The box takes its height from the view box; the drawing fills the box. */}
      <View style={{ width: '100%', aspectRatio: width! / height! }}>
        <Svg
          width="100%"
          height="100%"
          viewBox={outline.viewBox}
          preserveAspectRatio="xMidYMid meet"
        >
          {[...base, ...overlays].map(([slug, d]) => {
            const region: RegionId = `${view}:${slug}`;
            const level = levels[region] ?? 0;
            return (
              <Fragment key={slug}>
                {level > 0 && (
                  // Opaque backing: a faint fill must not let a stronger region underneath show through.
                  <Path d={d} fill={theme.colors.surfaceHighest} fillOpacity={1} />
                )}
                <Path
                  testID={`body-map-${region}${level ? `-lit-${level}` : ''}`}
                  d={d}
                  strokeWidth={STROKE_WIDTH}
                  {...regionPaint(level, theme.colors)}
                />
              </Fragment>
            );
          })}
        </Svg>
      </View>
      <AppText variant="labelLarge" tone="muted" style={{ textAlign: 'center' }}>
        {t(view === 'front' ? 'bodyMapFront' : 'bodyMapBack')}
      </AppText>
    </View>
  );
}

function Swatch({ level, text }: { level: MapLevel; text: string }) {
  const { theme } = useTheme();
  const paint = regionPaint(level, theme.colors);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <View
        style={{
          width: theme.dimensions.iconSmall,
          height: theme.dimensions.iconSmall,
          borderRadius: theme.radius.xs,
          borderWidth: theme.dimensions.focusRing,
          borderColor: paint.stroke,
          backgroundColor: theme.colors.surfaceHighest,
          overflow: 'hidden',
        }}
      >
        <View style={{ flex: 1, backgroundColor: paint.fill, opacity: paint.fillOpacity }} />
      </View>
      <AppText variant="bodySmall">{text}</AppText>
    </View>
  );
}

export function BodyMap({
  data,
  label,
  legend,
}: {
  data: BodyMapData;
  /** The whole diagram in words. */
  label: string;
  legend: readonly { level: MapLevel; text: string }[];
}) {
  const { theme } = useTheme();
  const drawn = Object.keys(data.levels).length > 0;
  const missing = data.undrawn.length > 0 && (
    <AppText variant="bodySmall" tone="muted">
      {undrawnText(data.undrawn)}
    </AppText>
  );
  if (!drawn) return missing || null;
  return (
    <Card testID="body-map">
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={{ flexDirection: 'row', justifyContent: 'center', gap: theme.spacing.lg }}
      >
        <Figure view="front" levels={data.levels} />
        <Figure view="back" levels={data.levels} />
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: theme.spacing.lg,
        }}
      >
        {legend.map((entry) => (
          <Swatch key={entry.level} {...entry} />
        ))}
      </View>
      {missing}
    </Card>
  );
}
