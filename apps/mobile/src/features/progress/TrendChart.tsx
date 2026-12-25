import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';

export interface ChartPoint {
  key: string;
  /** The plotted value; null is a gap (nobody measured), drawn as nothing and never joined across. */
  value: number | null;
  /** A second line (the seven-day mean), when the chart has one. */
  secondary?: number | null;
  /** Everything a screen reader and the read-out say about this point. */
  label: string;
  /** The table row: its date or name, and its value (or "Not measured"). */
  title: string;
  valueText: string;
}

const PLOT = 160;
const DOT = 8;

/** Runs of consecutive measured points: a line never crosses a gap (PRD 8.2, 11.1). */
function segments(
  points: readonly ChartPoint[],
  pick: (p: ChartPoint) => number | null | undefined,
) {
  const runs: { index: number; value: number }[][] = [];
  let run: { index: number; value: number }[] = [];
  points.forEach((p, index) => {
    const value = pick(p);
    if (value === null || value === undefined) {
      if (run.length) runs.push(run);
      run = [];
    } else run.push({ index, value });
  });
  if (run.length) runs.push(run);
  return runs;
}

/**
 * A line or bar chart that works by touch and by screen reader (PRD 8.2: accessible point read-outs, gaps for unmeasured
 * days). Every point is a pressable column with its full label; pressing one shows its read-out. "Show as table" lists
 * every point as text, the chart's text equivalent.
 */
export function TrendChart({
  points,
  kind = 'line',
  testID = 'trend-chart',
}: {
  points: readonly ChartPoint[];
  kind?: 'line' | 'bar';
  testID?: string;
}) {
  const { theme } = useTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const [width, setWidth] = useState(0);
  const values = points
    .flatMap((p) => [p.value, p.secondary ?? null])
    .filter((v): v is number => v !== null);
  const low = kind === 'bar' ? 0 : Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const y = (v: number) => (kind === 'bar' ? 0 : DOT / 2) + ((v - low) / span) * (PLOT - DOT);
  const x = (index: number) => ((index + 0.5) / points.length) * width;
  const hasMean = points.some((p) => p.secondary !== null && p.secondary !== undefined);
  const current = points.find((p) => p.key === selected);
  const latest = points.findLast((p) => p.value !== null)?.key;
  const loud = selected ?? latest;
  const line = (
    pick: (p: ChartPoint) => number | null | undefined,
    colour: string,
    stroke: number,
  ) =>
    segments(points, pick).map((run) => (
      <Polyline
        key={`${run[0]!.index}`}
        points={run.map((p) => `${x(p.index)},${PLOT - y(p.value)}`).join(' ')}
        fill="none"
        stroke={colour}
        strokeWidth={stroke}
      />
    ));
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="label" testID="trend-readout" accessibilityLiveRegion="polite">
        {current ? current.label : t('chartTouchHint')}
      </AppText>
      {table ? (
        <View style={{ gap: theme.spacing.xs }}>
          {points.map((p) => (
            <View
              key={p.key}
              testID={`trend-row-${p.key}`}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                gap: theme.spacing.md,
              }}
            >
              <AppText>{p.title}</AppText>
              <AppText tone={p.value === null ? 'muted' : 'default'}>{p.valueText}</AppText>
            </View>
          ))}
        </View>
      ) : (
        <View
          testID={testID}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: PLOT }}
        >
          {width > 0 && kind === 'line' && (
            <Svg width={width} height={PLOT} style={{ position: 'absolute' }}>
              {/* With a mean, the mean is the line and the raw days are dots; otherwise the values are the line. */}
              {line(
                hasMean ? (p) => p.secondary : (p) => p.value,
                theme.colors.dataTrain,
                theme.dimensions.waveStroke,
              )}
            </Svg>
          )}
          <View style={{ flexDirection: 'row', height: PLOT }}>
            {points.map((p) => (
              <Pressable
                key={p.key}
                accessibilityRole="button"
                accessibilityLabel={p.label}
                accessibilityState={{ selected: p.key === selected }}
                onPress={() => setSelected(p.key)}
                // With a mouse or a keyboard the point under it reads out at once.
                onHoverIn={() => setSelected(p.key)}
                onFocus={() => setSelected(p.key)}
                style={{ flex: 1, height: PLOT, alignItems: 'center' }}
              >
                {p.value !== null && kind === 'line' && (
                  <View
                    testID={`trend-dot-${p.key}`}
                    style={{
                      position: 'absolute',
                      bottom: y(p.value) - DOT / 2,
                      width: p.key === loud ? DOT * 1.5 : DOT,
                      height: p.key === loud ? DOT * 1.5 : DOT,
                      borderRadius: theme.radius.full,
                      backgroundColor:
                        p.key === loud ? theme.colors.primary : theme.colors.onSurfaceVariant,
                    }}
                  />
                )}
                {kind === 'bar' &&
                  (p.value === null ? (
                    <View
                      style={{
                        position: 'absolute',
                        bottom: 0,
                        width: '60%',
                        height: theme.spacing.sm,
                        borderRadius: theme.radius.full,
                        borderWidth: theme.dimensions.border,
                        borderColor: theme.colors.outline,
                      }}
                    />
                  ) : (
                    <View
                      style={{
                        position: 'absolute',
                        bottom: 0,
                        width: '60%',
                        height: Math.max(theme.spacing.xs, y(p.value)),
                        borderRadius: theme.radius.sm,
                        backgroundColor:
                          p.key === loud ? theme.colors.dataTrain : theme.colors.outline,
                      }}
                    />
                  ))}
              </Pressable>
            ))}
          </View>
        </View>
      )}
      {!table && points.length > 1 && (
        // Every point already says its own date to a screen reader.
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ flexDirection: 'row', justifyContent: 'space-between', gap: theme.spacing.md }}
        >
          <AppText variant="caption" tone="muted" style={{ flexShrink: 1 }}>
            {points[0]!.title}
          </AppText>
          <AppText variant="caption" tone="muted" style={{ flexShrink: 1, textAlign: 'right' }}>
            {points.at(-1)!.title}
          </AppText>
        </View>
      )}
      <AppButton
        variant="outline"
        label={t(table ? 'chartShowChart' : 'chartShowTable')}
        onPress={() => setTable((on) => !on)}
      />
    </View>
  );
}
