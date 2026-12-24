import { SvgXml } from 'react-native-svg';
import type { ColorValue } from 'react-native';
import { useTheme } from '@/theme';
import { momentumAssetRoles, momentumAssets } from './momentum-assets';

/**
 * A bundled Momentum asset. Every asset paints its shape in `currentColor`, and this component supplies
 * the colour: the caller's `tint` when given, otherwise the asset's semantic role (momentumAssetRoles)
 * from the current theme. The XML is passed through unchanged, except that `solid` drops the group
 * opacity an export was drawn with as a faint backdrop, so the same shape can be a fill.
 */
export function MomentumAsset({
  name,
  size,
  tint,
  solid = false,
}: {
  name: keyof typeof momentumAssets;
  size?: number;
  tint?: ColorValue;
  solid?: boolean;
}) {
  const { theme } = useTheme();
  const side = size ?? theme.dimensions.icon;
  return (
    <SvgXml
      xml={solid ? momentumAssets[name].replace(/ opacity="[^"]*"/, '') : momentumAssets[name]}
      color={tint ?? theme.colors[momentumAssetRoles[name]]}
      width={side}
      height={side}
    />
  );
}
