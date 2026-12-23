import { useState } from 'react';
import { View } from 'react-native';
import { formatWeight, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';
import { lookBackFrom } from './look-back';
import type { HealthProbe } from './probe';
import { FITLOG_MARKER, type HealthStore, type HealthWeight } from './types';

/** The value the probe writes, standing in for a weight from another app. */
const PROBE_WEIGHT_KG = 64.5;

/**
 * Only in the journey build with the health probe (platform.android.ts), where every read is limited to what that build
 * itself wrote: write a test weight, list the test records the health store now holds, and remove them.
 */
export function ProbeActions({
  health,
  probe,
  since,
  onFailure,
}: {
  health: HealthStore;
  probe: HealthProbe;
  since: string | null;
  onFailure: () => void;
}) {
  const { theme } = useTheme();
  const [records, setRecords] = useState<readonly HealthWeight[] | null>(null);
  const from = () => since ?? lookBackFrom(Date.now());
  const run = (work: () => Promise<void>) => void work().catch(onFailure);
  const line = (record: HealthWeight) =>
    `${formatWeight(record.weightKg, 'kg')} (${t(
      record.marker?.startsWith(FITLOG_MARKER) ? 'healthProbeFitLog' : 'healthProbeTest',
    )})`;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppButton
        variant="secondary"
        label={t('healthProbeWrite')}
        onPress={() => run(() => probe.write(PROBE_WEIGHT_KG))}
      />
      <AppButton
        variant="secondary"
        label={t('healthProbeShow')}
        onPress={() => run(async () => setRecords(await health.read(from())))}
      />
      {records && (
        <AppText>
          {tf('healthProbeList', { count: records.length, list: records.map(line).join(', ') })}
        </AppText>
      )}
      <AppButton
        variant="secondary"
        label={t('healthProbeClear')}
        onPress={() =>
          run(async () => {
            await probe.clear(from());
            setRecords(null);
          })
        }
      />
    </View>
  );
}
