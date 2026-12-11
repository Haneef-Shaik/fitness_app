import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { requireBackend } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { AppButton, Field, Header, Screen } from '@/ui';
import { failureKind } from './account-api';
import { StatusLine, saveFailureText } from './parts';

const NAME_MAX = 100;

/** The edit-profile form K-01 opens: display name and weekly goal. Language, units and time zone are K-03. */
export function ProfileScreen() {
  const { profile, store } = useMember();
  const router = useRouter();
  const [name, setName] = useState(profile.displayName);
  const [weekly, setWeekly] = useState(String(profile.weeklyGoal));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setError('');
    const trimmed = name.trim();
    const goal = Number(weekly);
    if (!trimmed || trimmed.length > NAME_MAX || !Number.isInteger(goal) || goal < 1 || goal > 7) {
      setError(t('invalidProfile'));
      return;
    }
    setBusy(true);
    try {
      const { error: failure } = await requireBackend()
        .from('profiles')
        .update({ display_name: trimmed, weekly_goal: goal, updated_at: new Date().toISOString() })
        .eq('id', profile.id);
      if (failure) throw failure;
      await store.updateProfile({ ...profile, displayName: trimmed, weeklyGoal: goal });
      router.back();
    } catch (failure) {
      setError(saveFailureText(failureKind(failure)));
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
      <Field label={t('weeklyGoal')} value={weekly} onChangeText={setWeekly} inputMode="numeric" />
      <StatusLine text={error} tone="error" />
      <AppButton label={t('save')} loading={busy} onPress={() => void save()} />
    </Screen>
  );
}
