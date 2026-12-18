import { useState } from 'react';
import { View } from 'react-native';
import { platePairs } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatMeasure, formatNumber, labelWithUnit, t, tf, withUnit } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Field } from '@/ui';
import { Ink } from './parts/Ink';
import { TrainFrame } from './parts/TrainFrame';
import { ActionFailure, useAction } from './parts/use-action';

const PLATES = { kg: [25, 20, 15, 10, 5, 2.5, 1.25], lb: [45, 35, 25, 10, 5, 2.5] } as const;
const BAR = { kg: '20', lb: '45' } as const;
/** One saved set of plates per unit: kilogram plates mean nothing to a member who now loads pounds. */
const presetKey = (unit: string) => `plates-preset:${unit}`;

/** E-12 plate calculator: the bar is subtracted, the rest split between two sides with the largest plates owned, and what cannot be loaded is shown, never rounded away (PRD 7.3). */
export function PlatesScreen() {
  const { profile, store, drafts } = useMember();
  const { theme } = useTheme();
  const unit = profile.weightUnit;
  const { run, busy, failure } = useAction();
  const PRESET = presetKey(unit);
  const saved = Array.isArray(drafts[PRESET])
    ? (drafts[PRESET] as unknown[]).filter((v): v is number => typeof v === 'number')
    : null;
  const [target, setTarget] = useState('');
  const [bar, setBar] = useState<string>(BAR[unit]);
  const [owned, setOwned] = useState<readonly number[]>(saved ?? PLATES[unit]);
  const [note, setNote] = useState(false);
  const targetN = Number(target.replace(',', '.'));
  const barN = Number(bar.replace(',', '.'));
  let result: ReturnType<typeof platePairs> | null = null;
  let below = false;
  if (target.trim() !== '' && Number.isFinite(targetN) && Number.isFinite(barN)) {
    if (targetN < barN) below = true;
    else {
      try {
        result = platePairs(targetN, barN, [...owned]);
      } catch {
        result = null;
      }
    }
  }
  return (
    <TrainFrame title={t('plateCalculator')}>
      <Field
        label={labelWithUnit(t('targetWeight'), unit)}
        value={target}
        onChangeText={setTarget}
        inputMode="decimal"
      />
      <Field
        label={labelWithUnit(t('barWeight'), unit)}
        value={bar}
        onChangeText={setBar}
        inputMode="decimal"
      />
      <AppText variant="label">{t('trainPlatesAvailable')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {PLATES[unit].map((p) => (
          <Chip
            key={p}
            label={formatNumber(p)}
            tone="neutral"
            selected={owned.includes(p)}
            onPress={() => {
              setNote(false);
              setOwned(owned.includes(p) ? owned.filter((x) => x !== p) : [...owned, p]);
            }}
          />
        ))}
      </View>
      {below && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t('trainPlatesBelowBar')}
        </AppText>
      )}
      {result && (
        <Card tone="accent" radius="hero">
          <Ink on="accent" variant="label">
            {t('trainPlatesPerSide')}
          </Ink>
          <Ink on="accent" variant="headline">
            {result.perSide.length
              ? withUnit(result.perSide.map((p) => formatNumber(p)).join(' + '), unit)
              : formatMeasure(0, unit)}
          </Ink>
          {result.remainderKg > 1e-6 ? (
            <Ink on="accent">
              {tf('trainPlatesShort', {
                value: formatMeasure(Math.round(result.remainderKg * 100) / 100, unit),
                nearest: formatMeasure(Math.round(result.achievedKg * 100) / 100, unit),
              })}
            </Ink>
          ) : (
            <Ink on="accent">{tf('trainPlatesExact', { value: formatMeasure(targetN, unit) })}</Ink>
          )}
        </Card>
      )}
      <ActionFailure failure={failure} />
      <AppButton
        label={t('trainPlatesSave')}
        variant="secondary"
        loading={busy}
        onPress={() => {
          void run(async () => {
            await store.saveDraft(PRESET, [...owned]);
            setNote(true);
          });
        }}
      />
      {note && (
        <AppText variant="caption" tone="muted">
          {t('trainPlatesSaved')}
        </AppText>
      )}
    </TrainFrame>
  );
}
