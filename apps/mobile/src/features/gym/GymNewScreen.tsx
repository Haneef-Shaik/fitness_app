import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { gymCommand } from '@/data/gym-api';
import { useDraft } from '@/data/useDraft';
import { useMember } from '@/data/MemberProvider';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useShell } from '@/shell/ShellProvider';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Field, Header, Screen } from '@/ui';
import { gymRoleFor } from './roles';

const CODE = /^[A-Z0-9]{2,12}$/;
/** How long to wait for the account's gyms to list the new one before showing the list itself. */
const OPEN_WAIT_MS = 5000;

/** Why a new gym was not saved. The server's own words can name tables or constraints, so they are never shown. */
const problemOf = (error: unknown): CopyKey => {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '23505') return 'deskGymCodeTaken';
  return code === '23514' ? 'deskGymCodeBad' : 'saveFailedDraft';
};

/**
 * Opens a gym that was just created. The role is the server's, so the account's gyms are read again and the gym opens once they
 * list it; the route gate would refuse it before that. If they never do, the list of gyms opens instead.
 */
function useOpenCreated(created: string | null) {
  const { gyms } = useShell();
  const router = useRouter();
  const opened = useRef(false);
  const ready = created !== null && gyms.status === 'ready' && !!gymRoleFor(gyms.value, created);
  useEffect(() => {
    if (created === null || opened.current) return undefined;
    if (ready) {
      opened.current = true;
      router.replace({ pathname: '/gym/[gymId]/today', params: { gymId: created } });
      return undefined;
    }
    const timer = setTimeout(() => {
      opened.current = true;
      router.replace('/gyms');
    }, OPEN_WAIT_MS);
    return () => clearTimeout(timer);
  }, [created, ready, router]);
}

/** O-01: create a gym. The creator becomes its owner on the server; nothing here grants a role. */
export function GymNewScreen() {
  const { profile } = useMember();
  const { refresh } = useShell();
  const { theme } = useTheme();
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
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const value = draft.value;
  const nameMissing = value.name.trim() === '';
  const codeWrong = !CODE.test(value.code);
  const codeProblem = problem === 'deskGymCodeTaken' || problem === 'deskGymCodeBad';
  const set = (patch: Partial<typeof value>) => draft.setValue((d) => ({ ...d, ...patch }));
  const optional = (key: CopyKey) => tf('deskOptional', { label: t(key) });
  useOpenCreated(created);

  async function save() {
    setTried(true);
    if (nameMissing || codeWrong || busy) return;
    setBusy(true);
    setProblem(null);
    const { id, operation, name, code, address, contact, timezone } = value;
    try {
      await gymCommand(
        id,
        'gym.create',
        { name: name.trim(), code, address, contact, timezone },
        operation,
      );
      await draft.clear();
      refresh();
      setCreated(id);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  }

  const codeError =
    tried && codeWrong ? t('deskGymCodeBad') : codeProblem && problem ? t(problem) : null;
  return (
    <Screen>
      <Header title={t('createGym')} back />
      <AppText tone="muted">{t('createGymNotice')}</AppText>
      <Field
        label={t('gymName')}
        value={value.name}
        autoCapitalize="words"
        onChangeText={(name) => set({ name })}
        {...(tried && nameMissing ? { error: t('deskNameNeeded') } : {})}
      />
      <View style={{ gap: theme.spacing.sm }}>
        <Field
          label={t('gymCode')}
          value={value.code}
          autoCapitalize="characters"
          autoCorrect={false}
          onChangeText={(code) => {
            setProblem(null);
            set({ code: code.trim().toUpperCase() });
          }}
          {...(codeError === null ? {} : { error: codeError })}
        />
        <AppText variant="caption" tone="muted">
          {t('deskGymCodeHint')}
        </AppText>
      </View>
      <Field
        label={optional('address')}
        value={value.address}
        onChangeText={(address) => set({ address })}
      />
      <Field
        label={optional('contact')}
        value={value.contact}
        onChangeText={(contact) => set({ contact })}
      />
      <Field
        label={t('timezoneLabel')}
        value={value.timezone}
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={(timezone) => set({ timezone })}
      />
      {problem && !codeProblem && <Banner kind="error" message={t(problem)} />}
      <AppButton label={t('createGym')} loading={busy} onPress={() => void save()} />
    </Screen>
  );
}
