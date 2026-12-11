import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { Choice, Header, Screen } from '@/ui';
import { ProgressBodyView } from './ProgressBodyView';
import { ProgressHabitsView, ProgressStrengthView } from './ProgressStrengthView';

type Mode = 'strength' | 'body' | 'habits';

/** I-01 Progress: strength, body and habits, each from the member's own records only. */
export function ProgressScreen() {
  const { profile, offline, lastLoadedAt } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('strength');
  return (
    <Screen>
      <Header title={t('progress')} action={t('goals')} onAction={() => router.push('/goals')} />
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        {(['strength', 'body', 'habits'] as const).map((v) => (
          <Choice key={v} label={t(v)} selected={mode === v} onPress={() => setMode(v)} />
        ))}
      </View>
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={lastLoadedAt}
        timeZone={profile.timezone}
      >
        {mode === 'strength' && <ProgressStrengthView />}
        {mode === 'body' && <ProgressBodyView />}
        {mode === 'habits' && <ProgressHabitsView />}
      </CachedContent>
    </Screen>
  );
}
