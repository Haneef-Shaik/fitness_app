import { useEffect, useState } from 'react';
import { noteRemoval } from '@/data/copy-removals';
import { BackHandler, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { localDateAt, type DeletionPreview } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { gymOperations } from '@/data/gym-outbox';
import { formatDate, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Field, Header, Screen, StatePanel } from '@/ui';
import {
  currentIdentity,
  deletionPreview,
  failureKind,
  reauthenticate,
  requestDeletion,
  signOutThisDevice,
  type DeletionReceipt,
  type Identity,
} from './account-api';
import { ConfirmByCode } from './ConfirmByCode';
import { forgetAccountOnDevice } from './account-device';
import {
  NO_STATUS,
  RemoteView,
  StatusLine,
  failedStatus,
  useRemote,
  type ActionStatus,
} from './parts';

interface Loaded {
  readonly preview: DeletionPreview;
  readonly identity: Identity;
}

const loadAll = async (): Promise<Loaded> => {
  const [preview, identity] = await Promise.all([deletionPreview(), currentIdentity()]);
  return { preview, identity };
};

/** K-07b (PRD 22.3): reauthenticate, review the consequences, type the word, confirm. */
export function DeleteAccountScreen() {
  const { profile } = useMember();
  const remote = useRemote(loadAll);
  const [done, setDone] = useState<{ receipt: DeletionReceipt; deviceCleared: boolean } | null>(
    null,
  );
  return (
    <Screen>
      {done ? (
        <Receipt
          receipt={done.receipt}
          deviceCleared={done.deviceCleared}
          timeZone={profile.timezone}
        />
      ) : (
        <>
          <Header title={t('setDeleteTitle')} back />
          <RemoteView
            remote={remote}
            timeZone={profile.timezone}
            loadingLabel={t('setDeleteTitle')}
          >
            {(loaded) => (
              <Review
                loaded={loaded}
                onReload={remote.reload}
                onDeleted={(receipt, deviceCleared) => setDone({ receipt, deviceCleared })}
              />
            )}
          </RemoteView>
        </>
      )}
    </Screen>
  );
}

function Review({
  loaded: { preview, identity },
  onReload,
  onDeleted,
}: {
  loaded: Loaded;
  onReload: () => void;
  onDeleted: (receipt: DeletionReceipt, deviceCleared: boolean) => void;
}) {
  const { theme } = useTheme();
  const router = useRouter();
  const { profile, operations, store } = useMember();
  const word = t('setDeleteWord');
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [operationId] = useState(() => Crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  const [reauthStatus, setReauthStatus] = useState<ActionStatus>(NO_STATUS);
  const pending =
    operations.filter((o) => o.status !== 'synced').length +
    gymOperations(store).filter((o) => o.status !== 'confirmed').length;
  const soleOwner = preview.soleOwnerGyms.length > 0;
  const needsReauth = preview.reauthenticationRequired;
  const ready = typed === word && !needsReauth && !soleOwner;

  /** The button names the first thing still missing. A sign-in can also grow too old while the page is open. */
  function deleteLabel() {
    if (soleOwner) return t('setDeleteTransferFirst');
    if (needsReauth) return t('setDeleteConfirmFirst');
    return ready ? t('setDeleteNow') : tf('setDeleteTypeFirst', { word });
  }

  async function confirmIdentity() {
    if (!identity.email) return;
    setBusy(true);
    setReauthStatus(NO_STATUS);
    try {
      await reauthenticate(identity.email, password);
      setPassword('');
      onReload();
    } catch (failure) {
      setReauthStatus(
        failedStatus(
          failureKind(failure) === 'invalid' ? t('setReauthWrong') : t('setActionFailed'),
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeletion() {
    if (!ready) return;
    setBusy(true);
    setStatus(NO_STATUS);
    try {
      const receipt = await requestDeletion(operationId);
      // The server has ended every session; this phone now forgets the account's data before showing the receipt.
      // Each part is tried; if any fails, the receipt says this phone may still hold some of it.
      // Saves still on their way write nothing after this (G19.cold).
      noteRemoval(profile.id);
      const cleared = await Promise.allSettled([store.clear(), forgetAccountOnDevice(profile.id)]);
      onDeleted(
        receipt,
        cleared.every((result) => result.status === 'fulfilled'),
      );
    } catch (failure) {
      const kind = failureKind(failure);
      if (kind === 'reauth' || kind === 'soleOwner') onReload();
      else setStatus(failedStatus(t('setActionFailed')));
    } finally {
      setBusy(false);
    }
  }

  const lines = [
    pending > 0 ? tf('setConsequencePending', { count: formatNumber(pending) }) : null,
    preview.photos > 0 ? tf('setConsequencePhotos', { count: formatNumber(preview.photos) }) : null,
    preview.activeExports > 0 ? t('setConsequenceExports') : null,
    preview.staffRoles > 0
      ? tf('setConsequenceStaff', { count: formatNumber(preview.staffRoles) })
      : null,
    t('setConsequenceExport'),
    t('setConsequenceGym'),
    t('setConsequenceStore'),
  ].filter((line): line is string => line !== null);

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Card>
        <AppText variant="titleMedium">{t('setDeleteRevokedTitle')}</AppText>
        <AppText tone="muted">
          {tf('setDeleteRevokedBody', { days: formatNumber(preview.erasureDays) })}
        </AppText>
      </Card>
      <Card>
        <AppText variant="titleMedium">{t('setDeleteBeforeTitle')}</AppText>
        {lines.map((line) => (
          <AppText key={line} tone="muted">
            {line}
          </AppText>
        ))}
      </Card>
      {soleOwner && (
        <StatePanel
          kind="unauthorized"
          title={t('setSoleOwnerTitle')}
          body={tf('setSoleOwnerBody', {
            gyms: preview.soleOwnerGyms.map((g) => g.name).join(', '),
          })}
        />
      )}
      {needsReauth && (
        <Card tone="high">
          <AppText variant="titleMedium">{t('setReauthTitle')}</AppText>
          {identity.passwordMissing && identity.email ? (
            <ConfirmByCode
              email={identity.email}
              intro={t('setPasswordMissing')}
              onConfirmed={onReload}
            />
          ) : identity.hasPassword && identity.email ? (
            <>
              <AppText tone="muted">{t('setReauthBody')}</AppText>
              <Field
                label={t('setPassword')}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="current-password"
              />
              <StatusLine
                text={reauthStatus.text}
                tone="error"
                reference={reauthStatus.reference}
              />
              <AppButton
                label={t('setReauthConfirm')}
                variant="secondary"
                loading={busy}
                disabled={!password}
                onPress={() => void confirmIdentity()}
              />
              <ConfirmByCode
                email={identity.email}
                intro={t('setCodeConfirmInstead')}
                onConfirmed={onReload}
              />
            </>
          ) : (
            <AppText tone="muted">{t('setReauthNoPassword')}</AppText>
          )}
        </Card>
      )}
      <Field
        label={tf('setTypeDelete', { word })}
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
      />
      <StatusLine text={status.text} tone="error" reference={status.reference} />
      <AppButton
        label={deleteLabel()}
        disabled={!ready}
        loading={busy}
        onPress={() => void confirmDeletion()}
      />
      <AppButton
        label={t('setExportFirst')}
        variant="secondary"
        onPress={() => router.push('/account-exports')}
      />
    </View>
  );
}

function Receipt({
  receipt,
  deviceCleared,
  timeZone,
}: {
  receipt: DeletionReceipt;
  deviceCleared: boolean;
  timeZone: string;
}) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState(false);
  const [closeStatus, setCloseStatus] = useState<ActionStatus>(NO_STATUS);
  // Made once: the note about what this phone could not clear keeps the same reference while it is shown.
  const [forgetFailure] = useState(() =>
    deviceCleared ? NO_STATUS : failedStatus(t('setDeviceForgetFailed')),
  );
  // The account is gone: Android's back button must not return to a workspace that can no longer sync.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <AppText variant="headline" accessibilityRole="header">
        {t('setDeletedTitle')}
      </AppText>
      <AppText>
        {tf('setDeletedBody', { due: formatDate(localDateAt(receipt.dueBy, timeZone), 'long') })}
      </AppText>
      <Card tone="high">
        <AppText variant="titleMedium" selectable>
          {tf('setDeletedReference', { id: receipt.requestId })}
        </AppText>
        <AppText tone="muted">{t('setDeletedKeepId')}</AppText>
      </Card>
      <StatusLine text={forgetFailure.text} tone="error" reference={forgetFailure.reference} />
      <StatusLine text={closeStatus.text} tone="error" reference={closeStatus.reference} />
      <AppButton
        label={t('setDeletedClose')}
        loading={busy}
        onPress={() => {
          setBusy(true);
          setCloseStatus(NO_STATUS);
          // The sessions are already gone on the server; signing out here removes this phone's copy of the session.
          void signOutThisDevice()
            .catch(() => setCloseStatus(failedStatus(t('setCloseFailed'))))
            .finally(() => setBusy(false));
        }}
      />
    </View>
  );
}
