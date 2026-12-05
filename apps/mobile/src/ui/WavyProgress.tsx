import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { formatNumber } from '@/lib/i18n';
import { useReducedMotion } from '@/motion';
import { useTheme } from '@/theme';
import { waveTravelMs } from '@/theme/tokens';
import { wavyArcPath, wavyLinePath } from './wave-path';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export interface WavyProgressProps {
  variant: 'linear' | 'circular';
  /** Between 0 and 1; null while the amount is unknown (the indicator is then busy, with no value). */
  value: number | null;
  /** What is progressing, from `t()`: the screen reader's name for the bar. */
  label: string;
  /** The value as words for a screen reader, from `t()` (for example "54 seconds left"); the percentage by default. */
  valueText?: string;
  /** Diameter of the circular indicator in dp; the theme's `wavyRing` by default. */
  size?: number;
  /** Shown in the middle of the circular indicator, for instance the time left. */
  children?: ReactNode;
  testID?: string;
}

/** The value kept inside 0..1; NaN counts as unknown. */
export function clampProgress(value: number | null): number | null {
  if (value === null || Number.isNaN(value)) return null;
  return Math.min(1, Math.max(0, value));
}

/**
 * M3 Expressive wavy progress, linear (the logger and upload bars) or circular (the rest timer). The
 * wave travels along the filled part while time runs; with Reduce Motion it holds still, and the
 * state is the same. The value is always announced, so the wave carries no meaning alone.
 */
export function WavyProgress({
  variant,
  value,
  label,
  valueText,
  size,
  children,
  testID,
}: WavyProgressProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const phase = useSharedValue(0);
  const { dimensions, colors } = theme;
  const progress = clampProgress(value);
  const waving = progress === null || progress > 0;
  const percent = progress === null ? null : Math.round(progress * 100);

  useEffect(() => {
    if (reduced || !waving) {
      phase.set(0);
      return undefined;
    }
    phase.set(withRepeat(withTiming(1, { duration: waveTravelMs, easing: Easing.linear }), -1));
    return () => cancelAnimation(phase);
  }, [reduced, waving, phase]);

  const { window, onLayout } = useLinearWidth();
  const stroke = dimensions.waveStroke;
  const amplitude = dimensions.waveAmplitude;
  const wavelength = dimensions.waveLength;
  const side = size ?? dimensions.wavyRing;
  const inset = stroke / 2 + amplitude;

  const length = progress === null ? window : window * progress;
  const lineHeight = 2 * inset;
  // Memoised on numbers, so the animated-props mapper is rebuilt only when the geometry changes, not on
  // every render (the rest timer re-renders every second).
  const sweep = 2 * Math.PI * (progress ?? 1);
  const line = useMemo(
    () => ({ length, amplitude, wavelength, baseline: inset }),
    [length, amplitude, wavelength, inset],
  );
  const ring = useMemo(
    () => ({
      cx: side / 2,
      cy: side / 2,
      radius: side / 2 - inset,
      amplitude,
      wavelength,
      start: 0,
      sweep,
    }),
    [side, inset, amplitude, wavelength, sweep],
  );

  const animatedProps = useAnimatedProps(() => ({
    d:
      variant === 'linear'
        ? wavyLinePath({ ...line, phase: phase.get() })
        : wavyArcPath({ ...ring, phase: phase.get() }),
  }));
  const firstFrame =
    variant === 'linear' ? wavyLinePath({ ...line, phase: 0 }) : wavyArcPath({ ...ring, phase: 0 });

  const wave = waving ? (
    <AnimatedPath
      testID="wavy-progress-wave"
      d={firstFrame}
      animatedProps={animatedProps}
      fill="none"
      stroke={colors.dataTrain}
      strokeWidth={stroke}
      strokeLinecap="round"
    />
  ) : null;

  const spoken =
    percent === null
      ? { accessibilityState: { busy: true } }
      : {
          accessibilityValue: {
            min: 0,
            max: 100,
            now: percent,
            text: valueText ?? `${formatNumber(percent)}%`,
          },
        };
  const common = {
    testID,
    accessible: true,
    accessibilityRole: 'progressbar' as const,
    accessibilityLabel: label,
    ...spoken,
  };

  if (variant === 'circular') {
    return (
      <View
        {...common}
        style={{ minWidth: side, minHeight: side, alignItems: 'center', justifyContent: 'center' }}
      >
        <Svg width={side} height={side} style={{ position: 'absolute' }}>
          <Circle
            cx={side / 2}
            cy={side / 2}
            r={ring.radius}
            fill="none"
            stroke={colors.surfaceHighest}
            strokeWidth={stroke}
          />
          {wave}
        </Svg>
        {children}
      </View>
    );
  }
  const trackFrom = Math.min(length, window);
  return (
    <View {...common} onLayout={onLayout} style={{ alignSelf: 'stretch', minHeight: lineHeight }}>
      <Svg width={window} height={lineHeight}>
        {trackFrom < window && (
          <Line
            x1={trackFrom}
            x2={window}
            y1={inset}
            y2={inset}
            stroke={colors.surfaceHighest}
            strokeWidth={stroke}
            strokeLinecap="round"
          />
        )}
        {wave}
      </Svg>
    </View>
  );
}

/** The width the linear bar fills: what layout reports, and until then the window less the page margins. */
function useLinearWidth() {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const fallback = Math.min(width, theme.dimensions.contentMaxWidth) - 2 * theme.spacing.lg;
  const onLayout = (event: LayoutChangeEvent) => setMeasured(event.nativeEvent.layout.width);
  return { window: measured ?? fallback, onLayout };
}
