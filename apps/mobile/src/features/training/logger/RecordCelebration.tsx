import { View, type DimensionValue } from 'react-native';
import type { Exercise } from '@fitlog/domain';
import { formatNumber, t, tf } from '@/lib/i18n';
import { Pop } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, ShapeBadge } from '@/ui';
import { MomentumAsset } from '@/ui/MomentumAsset';
import type { LiveRecord } from './live-record';
import { loadFigure, setValueText, unitName, type WeightUnit } from './logger-model';
import { LoggerFrame } from './LoggerFrame';

const kg = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });

function Bar({
  label,
  value,
  share,
  accent,
}: {
  label: string;
  value: string;
  share: number;
  accent: boolean;
}) {
  const { theme } = useTheme();
  const width: DimensionValue = `${Math.round(Math.min(1, Math.max(0.08, share)) * 100)}%`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
      <AppText
        variant="bodyMedium"
        tone="muted"
        style={{ minWidth: theme.dimensions.summaryMinWidth / 2 }}
      >
        {label}
      </AppText>
      <View
        style={{
          flex: 1,
          height: theme.spacing.md,
          borderRadius: theme.radius.full,
          backgroundColor: theme.colors.surfaceHigh,
        }}
      >
        <View
          style={{
            width,
            height: '100%',
            borderRadius: theme.radius.full,
            backgroundColor: accent ? theme.colors.dataGold : theme.colors.surfaceHighest,
          }}
        />
      </View>
      <AppText variant="labelLarge" tone={accent ? 'accent' : 'muted'}>
        {value}
      </AppText>
    </View>
  );
}

/**
 * E-11: a real, provisional personal record (a heavier load or a better e1RM than any earlier set).
 * It plays once for the set that earned it; Reduce Motion shows the same screen without movement
 * (`Pop` lands at its final state). No share action: nothing leaves the phone from here.
 */
export function RecordCelebration({
  record,
  exercise,
  unit,
  onContinue,
}: {
  record: LiveRecord;
  exercise: Exercise;
  unit: WeightUnit;
  onContinue: () => void;
}) {
  const { theme } = useTheme();
  const now =
    record.loadKg !== null && record.reps !== null
      ? { loadKg: record.loadKg, reps: record.reps }
      : null;
  const nowText = now ? setValueText({ ...nowSet, ...now }, exercise, unit) : '';
  const beforeText =
    record.before?.loadKg != null && record.before.reps !== null
      ? setValueText(
          { ...nowSet, loadKg: record.before.loadKg, reps: record.before.reps },
          exercise,
          unit,
        )
      : t('recordNoBefore');
  const measure = (v: { e1rmKg: number | null; loadKg: number | null } | null) =>
    v?.e1rmKg ?? v?.loadKg ?? 0;
  const share = record.before ? measure(record.before) / Math.max(measure(record), 1e-9) : 0;
  return (
    <LoggerFrame
      header={null}
      footer={
        <AppButton
          label={t('recordKeepGoing')}
          icon="play_arrow"
          size="logger"
          onPress={onContinue}
        />
      }
    >
      <View testID="record-celebration" style={{ alignItems: 'center', gap: theme.spacing.lg }}>
        <Pop from={0.3} style={{ alignItems: 'center', justifyContent: 'center' }}>
          <MomentumAsset name="imgSunny" size={theme.dimensions.wavyRing} />
          <View style={{ position: 'absolute' }}>
            <ShapeBadge
              icon="trophy"
              tone="accent"
              shape="cookie12"
              size={theme.dimensions.heroArt}
            />
          </View>
        </Pop>
        <Chip label={t('recordNew').toLocaleUpperCase()} tone="tonal" icon="star" />
        <AppText
          variant="headlineMedium"
          accessibilityRole="header"
          style={{ textAlign: 'center' }}
        >
          {record.exerciseName}
        </AppText>
        {now && (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.sm }}>
            <AppText variant="numberHero" style={{ color: theme.colors.dataGold }}>
              {loadFigure(now.loadKg, unit)}
            </AppText>
            <AppText variant="numberMedium" tone="muted">
              {unitName(unit)}
            </AppText>
            <AppText variant="numberMedium">
              {tf('recordTimesReps', { reps: formatNumber(now.reps) })}
            </AppText>
          </View>
        )}
        {record.e1rmKg !== null && (
          <Chip
            tone="neutral"
            icon="arrow_forward"
            label={
              record.e1rmDeltaKg !== null
                ? tf('recordE1rmUp', { value: kg(record.e1rmKg), delta: kg(record.e1rmDeltaKg) })
                : tf('loggerE1rm', { value: kg(record.e1rmKg) })
            }
          />
        )}
        <View style={{ alignSelf: 'stretch', gap: theme.spacing.sm }}>
          <Bar label={t('recordBefore')} value={beforeText} share={share} accent={false} />
          <Bar label={t('recordNow')} value={nowText} share={1} accent />
        </View>
        <AppText variant="bodyMedium" tone="muted" style={{ textAlign: 'center' }}>
          {record.provisional
            ? tf('loggerPair', {
                first: t(record.kind === 'maxLoad' ? 'recordHeaviest' : 'recordBestE1rm'),
                second: t('recordProvisional'),
              })
            : t(record.kind === 'maxLoad' ? 'recordHeaviest' : 'recordBestE1rm')}
        </AppText>
      </View>
    </LoggerFrame>
  );
}

/** A placeholder set used only to format values with the same rules as a logged set. */
const nowSet = {
  id: '00000000-0000-4000-8000-000000000000',
  mutationId: '00000000-0000-4000-8000-000000000000',
  instanceId: '00000000-0000-4000-8000-000000000000',
  reps: null,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  rpe: null,
  rir: null,
  type: 'working' as const,
  notes: '',
  performedAt: '1970-01-01T00:00:00.000Z',
  revision: 1,
  deletedAt: null,
};
