import { useState } from 'react';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { gymCommand } from '@/data/gym-api';
import { useDraft } from '@/data/useDraft';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { useShell } from '@/shell/ShellProvider';
import { AppButton, AppText, Field, Header, Screen } from '@/ui';

const FIELDS = ['name', 'code', 'address', 'contact', 'timezone'] as const;
const FIELD_LABELS = {
  name: 'gymName',
  code: 'gymCode',
  address: 'address',
  contact: 'contact',
  timezone: 'timezoneLabel',
} as const;

/** O-01: create a gym. The creator becomes its owner on the server; nothing here grants a role. */
export function GymNewScreen() {
  const { profile } = useMember();
  const { refresh } = useShell();
  const router = useRouter();
  const draft = useDraft('gym-create', {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    name: '',
    code: '',
    address: '',
    contact: '',
    timezone: profile.timezone,
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      const { id, operation, name, code, address, contact, timezone } = draft.value;
      await gymCommand(id, 'gym.create', { name, code, address, contact, timezone }, operation);
      await draft.clear();
      // The new gym is a new role: read the account's gyms again, then open the switcher, whose list the
      // server builds. The route gate admits the gym once the roles are read; it never trusts this screen.
      refresh();
      router.replace('/gyms');
    } catch {
      // The draft is kept; the server's own message is not shown (it can name tables or constraints).
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('createGym')} back />
      <AppText tone="muted">{t('createGymNotice')}</AppText>
      {FIELDS.map((key) => (
        <Field
          key={key}
          label={t(FIELD_LABELS[key])}
          value={draft.value[key]}
          onChangeText={(v) => draft.setValue((d) => ({ ...d, [key]: v }))}
        />
      ))}
      {failed && <AppText tone="error">{t('saveFailedDraft')}</AppText>}
      <AppButton
        label={t('createGym')}
        loading={busy}
        onPress={() => {
          void save();
        }}
      />
    </Screen>
  );
}
