import { View } from 'react-native';
import { formatNumber, t, tf } from '@/lib/i18n';
import { Pop } from '@/motion';
import { useTheme } from '@/theme';
import { AppText, ButtonGroup, Chip, ShapeBadge, WavyProgress } from '@/ui';
import type { LiveRecord } from './live-record';
import { clockText, estimatedMaxText, type WeightUnit } from './logger-model';
import { useTick } from './use-tick';

export interface LoggedSummary {
  /** 1-based position of the set within its exercise. */
  number: number;
  /** The set in words, `80 kg × 8`. */
  value: string;
  /** e1RM of the set, when the formula applies. */
  e1rmKg: number | null;
  record: LiveRecord | null;
}

/** The tonal "Set 3 logged" banner (E-04). It appears only after the durable write. */
export function LoggedBanner({ logged, unit }: { logged: LoggedSummary; unit: WeightUnit }) {
  const { theme } = useTheme();
  const quiet =
    logged.record && !logged.record.celebrate
      ? t(logged.record.kind === 'first' ? 'loggerFirstRecord' : 'loggerRepRecord')
      : null;
  return (
    <Pop
      testID="logged-banner"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
        padding: theme.spacing.md,
        borderRadius: theme.radius.list,
        backgroundColor: theme.colors.secondaryContainer,
      }}
    >
      <ShapeBadge icon="check" tone="tonal" shape="cookie9" />
      <View style={{ flex: 1, gap: theme.spacing.xs }}>
        <AppText variant="titleMedium" style={{ color: theme.colors.onSecondaryContainer }}>
          {tf('loggerSetLoggedTitle', { n: formatNumber(logged.number) })}
        </AppText>
        <AppText variant="bodyMedium" style={{ color: theme.colors.onSecondaryContainer }}>
          {logged.value}
        </AppText>
        {logged.e1rmKg !== null && (
          <AppText variant="bodySmall" style={{ color: theme.colors.onSecondaryContainer }}>
            {tf('loggerE1rm', { value: estimatedMaxText(logged.e1rmKg, unit) })}
          </AppText>
        )}
        {quiet && <Chip label={quiet} tone="neutral" icon="star" />}
      </View>
    </Pop>
  );
}

/** What follows the rest: the next set in figures, or the next exercise by name. */
export interface RestNext {
  kind: 'set' | 'exercise';
  label: string;
  value: string | null;
}

/** E-04: the rest timer, from the durable deadline, with −15 s / +15 s; End rest is the footer action. */
export function RestPanel({
  deadlineMs,
  total: totalSeconds,
  next,
  onAdjust,
}: {
  /** When the rest ends (wall clock, ms); the panel counts down to it on its own clock. */
  deadlineMs: number;
  total: number;
  next: RestNext;
  onAdjust: (seconds: number) => void;
}) {
  const { theme } = useTheme();
  const now = useTick();
  const remaining = Math.max(0, Math.ceil((deadlineMs - now) / 1000));
  // The length of the rest is clamped by the fresh time left here, not by the logger's (older) reading of the clock.
  const total = Math.max(totalSeconds, remaining);
  const left = clockText(remaining);
  return (
    <View style={{ gap: theme.spacing.lg, alignItems: 'stretch' }}>
      <View style={{ alignItems: 'center' }}>
        <WavyProgress
          testID="rest-timer"
          variant="circular"
          value={total > 0 ? remaining / total : null}
          label={t('loggerRestControls')}
          valueText={tf('loggerRestLeft', { time: left })}
        >
          <AppText variant="labelMedium" tone="muted">
            {t('loggerRestLabel').toLocaleUpperCase()}
          </AppText>
          <AppText variant="numberXL">{left}</AppText>
          <AppText variant="bodyMedium" tone="muted">
            {tf('loggerRestOf', { total: clockText(total) })}
          </AppText>
        </WavyProgress>
      </View>
      <ButtonGroup
        label={t('loggerRestControls')}
        items={[
          { key: 'less', label: t('loggerRestLess'), onPress: () => onAdjust(-15) },
          { key: 'more', label: t('loggerRestMore'), onPress: () => onAdjust(15) },
        ]}
      />
      <View
        style={{
          gap: theme.spacing.xs,
          padding: theme.spacing.lg,
          borderRadius: theme.radius.list,
          backgroundColor: theme.colors.surfaceContainer,
        }}
      >
        <AppText variant="bodyMedium" tone="muted">
          {next.label}
        </AppText>
        {next.value && (
          <AppText variant={next.kind === 'set' ? 'numberMedium' : 'titleLarge'}>
            {next.value}
          </AppText>
        )}
      </View>
    </View>
  );
}
