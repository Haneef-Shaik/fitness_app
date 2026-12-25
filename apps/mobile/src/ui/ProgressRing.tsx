import Svg, { Circle } from 'react-native-svg';
import { View } from 'react-native';
import { formatNumber } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface ProgressRingProps {
  value: number;
  /** Null when no target is set: the ring stays empty and the figure stands alone. */
  target: number | null;
  label: string;
  /** The unit shown after the figures to a screen reader, from `t()` (for example "g"). */
  unit?: string;
  /** Data still loading or partial: the ring stays empty rather than suggest a wrong share. */
  incomplete?: boolean;
}

/** The share of a target reached so far, between 0 and 1; 0 without a usable target. */
export function ringProportion(value: number, target: number | null, incomplete = false): number {
  if (!target || target <= 0 || incomplete || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value / target));
}

/**
 * The ring (H-01 protein, the Today card): the share of a target as an arc, the figure inside it and
 * the label under it. The figure is announced with its target, so the arc never carries meaning alone.
 * The box grows with large text rather than clip it; the ring itself keeps its size.
 */
export function ProgressRing({
  value,
  target,
  label,
  unit,
  incomplete = false,
}: ProgressRingProps) {
  const { theme } = useTheme();
  const size = theme.dimensions.ring;
  const stroke = theme.dimensions.ringStroke;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const proportion = ringProportion(value, target, incomplete);
  const figure = Math.round(value);
  const suffix = unit ? ` ${unit}` : '';
  const spoken = target ? `${figure} / ${target}${suffix}` : `${figure}${suffix}`;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label}: ${spoken}`}
      accessibilityValue={
        target && !incomplete
          ? { min: 0, max: target, now: Math.min(figure, target) }
          : { text: spoken }
      }
      style={{ alignItems: 'center', gap: theme.spacing.xs }}
    >
      <View
        style={{ minWidth: size, minHeight: size, justifyContent: 'center', alignItems: 'center' }}
      >
        <Svg width={size} height={size} style={{ position: 'absolute' }}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={theme.colors.surfaceHighest}
            strokeWidth={stroke}
          />
          <Circle
            testID="ring-arc"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={theme.colors.dataFuel}
            strokeWidth={stroke}
            strokeDasharray={`${circumference * proportion} ${circumference}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <AppText variant="numberSmall">{formatNumber(figure)}</AppText>
      </View>
      <AppText variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        {label}
      </AppText>
    </View>
  );
}
