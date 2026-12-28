import { useState } from 'react';
import { View } from 'react-native';
import { adminCommand } from '@/data/gym-register-api';
import { t } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Choice, Header, Screen } from '@/ui';
import { useGym } from '../GymProvider';
import { commandErrorKey, readAgain } from './command-error';

const DAYS: readonly CopyKey[] = [
  'ownDay0',
  'ownDay1',
  'ownDay2',
  'ownDay3',
  'ownDay4',
  'ownDay5',
  'ownDay6',
];

/** O-20: whether the register lists everyone who trains here, and the gym's opening days. Owner only (`gym.settings`). */
export function CoverageScreen() {
  const { gym, refresh } = useGym();
  const { theme } = useTheme();
  const [mode, setMode] = useState<'partial' | 'complete'>(
    gym.coverage_mode === 'complete' ? 'complete' : 'partial',
  );
  const [days, setDays] = useState<readonly number[]>(gym.opening_days);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; key: CopyKey } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      await adminCommand(gym.id, 'gym.update', {
        expectedRevision: gym.revision,
        coverageMode: mode,
        openingDays: [...days].sort((a, b) => a - b),
      });
      await readAgain(refresh);
      setMessage({ kind: 'success', key: 'ownCoverageSaved' });
    } catch (error) {
      const key = commandErrorKey(error);
      // Changed on another phone: the gym is read again, or every later try would name the old revision.
      const updated = key === 'ownErrChanged' && (await readAgain(refresh));
      setMessage({ kind: 'error', key: updated ? 'deskChangedUpdated' : key });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('ownCoverageTitle')} back />
      <AppText tone="muted">{t('ownCoverageIntro')}</AppText>
      <AppText variant="label">{t('ownCoverageQuestion')}</AppText>
      <Choice
        label={t('ownCoverageComplete')}
        selected={mode === 'complete'}
        onPress={() => setMode('complete')}
      />
      <Choice
        label={t('ownCoveragePartial')}
        selected={mode === 'partial'}
        onPress={() => setMode('partial')}
      />
      <AppText variant="label">{t('ownCoverageDays')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {DAYS.map((label, day) => (
          <Choice
            key={label}
            label={t(label)}
            selected={days.includes(day)}
            onPress={() =>
              setDays((now) => (now.includes(day) ? now.filter((d) => d !== day) : [...now, day]))
            }
          />
        ))}
      </View>
      {message && <Banner kind={message.kind} message={t(message.key)} />}
      <AppButton
        label={t('ownCoverageSave')}
        loading={busy}
        onPress={() => {
          void save();
        }}
      />
    </Screen>
  );
}
