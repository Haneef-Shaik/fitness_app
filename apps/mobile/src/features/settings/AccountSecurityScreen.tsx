import { useState } from 'react';
import { View } from 'react-native';
import type { MemberSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { passwordProblem } from '@/features/auth/auth-rules';
import { formatDateTime, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Field, Header, ListRow, Screen } from '@/ui';
import { LinkGoogleCard } from './LinkGoogleCard';
import {
  changePassword,
  currentIdentity,
  failureKind,
  listSessions,
  reauthenticate,
  revokeSession,
  signOutOtherDevices,
  type Identity,
} from './account-api';
import {
  NO_STATUS,
  RemoteView,
  RowIcon,
  SettingsGroup,
  StatusLine,
  TextAction,
  failedStatus,
  useRemote,
  type ActionStatus,
} from './parts';

/** A device's name from its user agent: the app, a browser, or unknown. The raw agent is never shown. */
export function deviceName(agent: string | null): string {
  if (agent && /okhttp|expo|reactnative|dalvik|cfnetwork/i.test(agent)) return t('setDeviceApp');
  if (agent && /mozilla/i.test(agent)) return t('setDeviceBrowser');
  return t('setDeviceUnknown');
}

const PROVIDERS: Readonly<Record<string, CopyKey>> = {
  google: 'setProviderGoogle',
  apple: 'setProviderApple',
  phone: 'setProviderPhone',
};

interface Loaded {
  readonly identity: Identity;
  readonly sessions: readonly MemberSession[];
}

const loadAll = async (): Promise<Loaded> => {
  const [identity, sessions] = await Promise.all([currentIdentity(), listSessions()]);
  // This phone first, then the others newest first.
  const ordered = [...sessions].sort((a, b) =>
    a.current !== b.current ? (a.current ? -1 : 1) : b.createdAt.localeCompare(a.createdAt),
  );
  return { identity, sessions: ordered };
};

/** K-02 (PRD 5.1): the verified email and phone, the password, and every signed-in device with sign-out. */
export function AccountSecurityScreen() {
  const { profile } = useMember();
  const remote = useRemote(loadAll);
  return (
    <Screen>
      <Header title={t('setAccountTitle')} back />
      <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setAccountTitle')}>
        {(loaded) => (
          <AccountBody
            loaded={loaded}
            timeZone={profile.timezone}
            onSessions={(sessions) => remote.replace({ ...loaded, sessions })}
          />
        )}
      </RemoteView>
    </Screen>
  );
}

function VerifiedRow({
  title,
  value,
  verified,
}: {
  title: string;
  value: string | null;
  verified: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
        flexWrap: 'wrap',
      }}
    >
      <View style={{ flex: 1, minWidth: 160, gap: theme.spacing.xs }}>
        <AppText variant="titleMedium">{title}</AppText>
        <AppText tone="muted">{value ?? t('setNotAdded')}</AppText>
      </View>
      {value && (
        <Chip
          label={verified ? t('setVerified') : t('setUnverified')}
          tone={verified ? 'accent' : 'neutral'}
          {...(verified ? { icon: 'check' as const } : {})}
        />
      )}
    </View>
  );
}

function AccountBody({
  loaded: { identity, sessions },
  timeZone,
  onSessions,
}: {
  loaded: Loaded;
  timeZone: string;
  onSessions: (sessions: readonly MemberSession[]) => void;
}) {
  const { theme } = useTheme();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState<ActionStatus>(NO_STATUS);
  const [deviceStatus, setDeviceStatus] = useState<ActionStatus>(NO_STATUS);
  const [busy, setBusy] = useState<string | null>(null);
  const others = sessions.filter((s) => !s.current);

  async function savePassword() {
    const problem = passwordProblem(password);
    if (problem) {
      setPasswordStatus({ text: t(problem), tone: 'error' });
      return;
    }
    // A session alone must not be enough to set a new password: it would also pass the deletion reauthentication.
    if (!current || !identity.email) {
      setPasswordStatus({ text: t('setCurrentPasswordNeeded'), tone: 'error' });
      return;
    }
    setBusy('password');
    try {
      try {
        await reauthenticate(identity.email, current);
      } catch (failure) {
        setPasswordStatus(
          failedStatus(
            failureKind(failure) === 'invalid' ? t('setReauthWrong') : t('setActionFailed'),
          ),
        );
        return;
      }
      await changePassword(password);
      setCurrent('');
      setPassword('');
      setPasswordStatus({ text: t('setPasswordChanged'), tone: 'default' });
    } catch (failure) {
      setPasswordStatus(
        failedStatus(
          failureKind(failure) === 'invalid' ? t('authErrPasswordShort') : t('setActionFailed'),
        ),
      );
    } finally {
      setBusy(null);
    }
  }

  async function signOut(session: MemberSession | 'others') {
    setBusy(session === 'others' ? 'others' : session.id);
    setDeviceStatus(NO_STATUS);
    try {
      if (session === 'others') {
        await signOutOtherDevices();
        onSessions(sessions.filter((s) => s.current));
        setDeviceStatus({ text: t('setSignedOutOthers'), tone: 'default' });
      } else {
        // A session the server no longer has is already signed out (elsewhere, or it expired).
        await revokeSession(session.id).catch((failure: unknown) => {
          if (failureKind(failure) !== 'notFound') throw failure;
        });
        onSessions(sessions.filter((s) => s.id !== session.id));
        setDeviceStatus({ text: t('setDeviceSignedOut'), tone: 'default' });
      }
    } catch {
      setDeviceStatus(failedStatus(t('setActionFailed')));
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Card>
        <VerifiedRow
          title={t('setEmail')}
          value={identity.email}
          verified={identity.emailVerified}
        />
        <VerifiedRow
          title={t('setPhone')}
          value={identity.phone}
          verified={identity.phoneVerified}
        />
      </Card>
      <Card>
        <AppText variant="titleMedium">{t('setPassword')}</AppText>
        {identity.hasPassword ? (
          <>
            <AppText tone="muted">{t('setPasswordSub')}</AppText>
            <Field
              label={t('setCurrentPassword')}
              value={current}
              onChangeText={setCurrent}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
            />
            <Field
              label={t('setNewPassword')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
            />
            <StatusLine
              text={passwordStatus.text}
              tone={passwordStatus.tone}
              reference={passwordStatus.reference}
            />
            <AppButton
              label={t('setChangePassword')}
              variant="secondary"
              loading={busy === 'password'}
              onPress={() => void savePassword()}
            />
          </>
        ) : (
          <AppText tone="muted">
            {tf('setNoPassword', {
              provider: t(PROVIDERS[identity.provider] ?? 'setProviderOther'),
            })}
          </AppText>
        )}
      </Card>
      <LinkGoogleCard linked={identity.providers.includes('google')} />
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('setSignedInOn')}
      </AppText>
      <SettingsGroup>
        {sessions.map((session) => {
          const name = deviceName(session.userAgent);
          const signedIn = formatDateTime(session.createdAt, timeZone);
          return (
            <View
              key={session.id}
              testID={`device-${session.id}`}
              style={{ gap: theme.spacing.xs }}
            >
              <ListRow
                title={session.current ? tf('setThisDevice', { device: name }) : name}
                supporting={tf('setDeviceSub', { signedIn })}
                leading={<RowIcon name={session.current ? 'check_circle' : 'lock'} />}
              />
              {!session.current && (
                <TextAction
                  label={t('setSignOutDevice')}
                  accessibilityLabel={tf('setSignOutDeviceLabel', { device: name, signedIn })}
                  busy={busy !== null}
                  onPress={() => void signOut(session)}
                />
              )}
            </View>
          );
        })}
      </SettingsGroup>
      <StatusLine
        text={deviceStatus.text}
        tone={deviceStatus.tone}
        reference={deviceStatus.reference}
      />
      {others.length > 0 && (
        <AppButton
          label={t('setSignOutOthers')}
          variant="outline"
          loading={busy === 'others'}
          onPress={() => void signOut('others')}
        />
      )}
    </View>
  );
}
