import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { requireBackend } from '@/lib/supabase';
import { formatNumber, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Choice, Field, Header, Screen } from '@/ui';
import { failureKind } from './account-api';
import { NO_STATUS, StatusLine, failedStatus, saveFailureText, type ActionStatus } from './parts';

const NAME_MAX = 100;
const WEEKLY_GOALS = [1, 2, 3, 4, 5, 6, 7] as const;

/** The edit-profile form K-01 opens: display name and weekly goal. Language, units and time zone are K-03. */
export function ProfileScreen() {
  const { profile, store } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const [name, setName] = useState(profile.displayName);
  const [weekly, setWeekly] = useState(profile.weeklyGoal);
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  const [busy, setBusy] = useState(false);

  async function save() {
    setStatus(NO_STATUS);
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > NAME_MAX) {
      setStatus({ text: t('setNameInvalid'), tone: 'error' });
      return;
    }
    setBusy(true);
    try {
      const { error: failure } = await requireBackend()
        .from('profiles')
        .update({
          display_name: trimmed,
          weekly_goal: weekly,
          updated_at: new Date().toISOString(),
        })
        .eq('id', profile.id);
      if (failure) throw failure;
      await store.updateProfile({ ...profile, displayName: trimmed, weeklyGoal: weekly });
      if (router.canGoBack()) router.back();
      else router.replace('/settings');
    } catch (failure) {
      setStatus(failedStatus(saveFailureText(failureKind(failure))));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('setProfileTitle')} back />
      <Field
        label={t('displayName')}
        value={name}
        onChangeText={setName}
        maxLength={NAME_MAX + 20}
      />
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="label">{t('weeklyGoal')}</AppText>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('weeklyGoal')}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs }}
        >
          {WEEKLY_GOALS.map((goal) => (
            <Choice
              key={goal}
              label={formatNumber(goal)}
              selected={weekly === goal}
              onPress={() => setWeekly(goal)}
            />
          ))}
        </View>
      </View>
      <StatusLine text={status.text} tone="error" reference={status.reference} />
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
    </Screen>
  );
}
