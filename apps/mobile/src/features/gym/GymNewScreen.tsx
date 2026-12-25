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
import { AppButton, AppText, Banner, Field, Header, Screen, StatePanel } from '@/ui';
import { gymRoleFor } from './roles';
import { isConnectionProblem, isSavedBefore } from './screens/command-error';
import { SavedBefore } from './screens/SavedBefore';

const CODE = /^[A-Z0-9]{2,12}$/;
/** Short enough to sit in front of every receipt number. */
const CODE_FROM_NAME_MAX = 8;
/** How long to wait for the account's gyms to list the new one before showing the list itself. */
const OPEN_WAIT_MS = 5000;

/** Why a new gym was not saved. The server's own words can name tables or constraints, so they are never shown. */
const problemOf = (error: unknown): CopyKey => {
  if (isConnectionProblem(error)) return 'ownErrOffline';
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '23505') return 'deskGymCodeTaken';
  return code === '23514' ? 'deskGymCodeBad' : 'saveFailedDraft';
};

const codeFromName = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_FROM_NAME_MAX);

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
    /** False while the code follows the name; what someone types stays, even when it is empty. */
    ownCode: false,
    address: '',
    contact: '',
    timezone: profile.timezone,
  });
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [savedBefore, setSavedBefore] = useState<string | null>(null);
  const value = draft.value;
  const nameMissing = value.name.trim() === '';
  const code = value.ownCode || value.code !== '' ? value.code : codeFromName(value.name);
  const codeWrong = !CODE.test(code);
  const codeProblem = problem === 'deskGymCodeTaken' || problem === 'deskGymCodeBad';
  const set = (patch: Partial<typeof value>) => draft.setValue((d) => ({ ...d, ...patch }));
  const optional = (key: CopyKey) => tf('deskOptional', { label: t(key) });
  useOpenCreated(created);

  async function save() {
    setTried(true);
    if (nameMissing || codeWrong || busy) return;
    setBusy(true);
    setProblem(null);
    const { id, operation, name, address, contact, timezone } = value;
    try {
      const gym = { name: name.trim(), code, address, contact, timezone };
      await gymCommand(id, 'gym.create', gym, operation);
      await draft.clear();
      refresh();
      setCreated(id);
    } catch (error) {
      // An earlier try created it, with the name and code it had then. They cannot be changed here, so that is said first.
      if (isSavedBefore(error)) {
        await draft.clear();
        refresh();
        return setSavedBefore(id);
      }
      setProblem(problemOf(error));
      setBusy(false);
    }
  }

  if (savedBefore !== null)
    return (
      <Screen>
        <Header title={t('createGym')} back />
        {created === null ? (
          <SavedBefore label={t('deskSavedSeeGym')} onOpen={() => setCreated(savedBefore)} />
        ) : (
          <StatePanel kind="loading" title={t('loadingData')} />
        )}
      </Screen>
    );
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
          value={code}
          autoCapitalize="characters"
          autoCorrect={false}
          onChangeText={(typed) => {
            setProblem(null);
            set({ code: typed.trim().toUpperCase(), ownCode: true });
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
