import { forwardRef } from 'react';
import Svg, { Circle, Rect, Text as SvgText } from 'react-native-svg';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { useTextStyle } from '@/ui/text-style';
import { wrapText } from './share-card';

export interface CardContent {
  /** Null when the member leaves gym branding out: no name and no gym colour. */
  readonly gymName: string | null;
  /** Null unless the member chose to put their (masked) name on it. */
  readonly memberName: string | null;
  readonly figure: string;
  readonly caption: string;
}

// The drawing's own units; the screen and the export both scale them.
const W = 360;
const H = 450;
const NAME_WIDTH = 20;
const CAPTION_WIDTH = 24;

/**
 * The share card, drawn once: what is previewed is what is exported. With the gym's name it wears the gym's brand colour (the
 * gym's own card, docs/22 §4); without it, the app's accent. Every word on it is in this tree, so nothing hidden can travel.
 */
export const ShareCardArt = forwardRef<Svg, CardContent & { readonly width: number }>(
  function ShareCardArt({ gymName, memberName, figure, caption, width }, ref) {
    const { theme } = useTheme();
    const { colors, radius, spacing } = theme;
    const still = { allowFontScaling: false };
    const huge = useTextStyle('displayLarge', still);
    const head = useTextStyle('headlineSmall', still);
    const title = useTextStyle('titleLarge', still);
    const small = useTextStyle('labelMedium', still);
    const fill = gymName === null ? colors.primaryContainer : colors.gymBrand;
    const ink = gymName === null ? colors.onPrimaryContainer : colors.onGymBrand;
    const margin = spacing.xl;
    const label = [gymName, figure, caption, memberName].filter(Boolean).join(', ');
    return (
      <Svg
        ref={ref}
        width={width}
        height={(width * H) / W}
        viewBox={`0 0 ${W} ${H}`}
        testID="share-card"
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
      >
        <Rect x={0} y={0} width={W} height={H} rx={radius.hero} fill={fill} />
        <Circle cx={W} cy={0} r={W / 2} fill={ink} fillOpacity={0.08} />
        <Circle cx={0} cy={H} r={W / 3} fill={ink} fillOpacity={0.08} />
        {gymName !== null &&
          wrapText(gymName, NAME_WIDTH, 2).map((line, index) => (
            <SvgText
              key={`${index}:${line}`}
              x={margin}
              y={margin + head.lineHeight * (index + 1)}
              fill={ink}
              fontFamily={head.fontFamily}
              fontSize={head.fontSize}
            >
              {line}
            </SvgText>
          ))}
        <SvgText
          x={W / 2}
          y={H / 2 + huge.fontSize / 2}
          fill={ink}
          textAnchor="middle"
          fontFamily={huge.fontFamily}
          fontSize={huge.fontSize * 2}
        >
          {figure}
        </SvgText>
        {wrapText(caption, CAPTION_WIDTH, 2).map((line, index) => (
          <SvgText
            key={`${index}:${line}`}
            x={W / 2}
            y={H / 2 + huge.lineHeight + title.lineHeight * (index + 1)}
            fill={ink}
            textAnchor="middle"
            fontFamily={title.fontFamily}
            fontSize={title.fontSize}
          >
            {line}
          </SvgText>
        ))}
        {memberName !== null && (
          <SvgText
            x={margin}
            y={H - margin - small.lineHeight * 2}
            fill={ink}
            fontFamily={title.fontFamily}
            fontSize={title.fontSize}
          >
            {wrapText(memberName, CAPTION_WIDTH, 1)[0]}
          </SvgText>
        )}
        <SvgText
          x={margin}
          y={H - margin}
          fill={ink}
          fontFamily={small.fontFamily}
          fontSize={small.fontSize}
        >
          {t('chlBrandFooter')}
        </SvgText>
      </Svg>
    );
  },
);
