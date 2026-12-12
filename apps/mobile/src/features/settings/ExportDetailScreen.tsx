import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, formatNumber, t, tf } from '@/lib/i18n';
import { NotFoundState } from '@/states/NotFoundState';
import { useTheme } from '@/theme';
import { AppButton, AppText, Header, ListRow, Screen, StatePanel } from '@/ui';
import { failureKind, getExport, type ExportBundle } from './account-api';
import { saveExportBundle } from './export-bundle';
import {
  NO_STATUS,
  RemoteView,
  StatusLine,
  failedStatus,
  useRemote,
  type ActionStatus,
} from './parts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One finished export: its files and row counts, and a way to save a copy; an expired one says so. */
export function ExportDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const valid = typeof id === 'string' && UUID.test(id);
  return (
    <Screen>
      <Header title={t('setExportTitle')} back />
      {valid ? <ExportBody id={id} /> : <ExportNotFound />}
    </Screen>
  );
}

function ExportNotFound() {
  const router = useRouter();
  return (
    <NotFoundState testID="export-not-found" onGoHome={() => router.replace('/account-exports')} />
  );
}

function Expired() {
  const router = useRouter();
  return (
    <StatePanel
      kind="error"
      icon="history"
      title={t('setExportExpiredTitle')}
      body={t('setExportExpiredBody')}
      action={{
        label: t('setExportRequestAgain'),
        onPress: () => router.replace('/account-exports'),
      }}
    />
  );
}

function ExportBody({ id }: { id: string }) {
  const { profile } = useMember();
  const remote = useRemote(() => getExport(id));
  if (remote.data === null && remote.failure?.kind === 'notFound') return <ExportNotFound />;
  if (remote.data === null && remote.failure?.kind === 'expired') return <Expired />;
  return (
    <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setExportTitle')}>
      {(bundle) =>
        bundle.status === 'expired' ? (
          <Expired />
        ) : (
          <Ready bundle={bundle} timeZone={profile.timezone} />
        )
      }
    </RemoteView>
  );
}

function Ready({ bundle, timeZone }: { bundle: ExportBundle; timeZone: string }) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  const files = bundle.files ?? [];
  if (expired) return <Expired />;

  async function save() {
    setBusy(true);
    setStatus({ text: t('setSavingBundle'), tone: 'default' });
    try {
      const name = await saveExportBundle(
        bundle.exportId,
        files,
        localDateAt(new Date(), timeZone),
      );
      setStatus({ text: tf('setBundleSaved', { name }), tone: 'default' });
    } catch (failure) {
      if (failureKind(failure) === 'expired') setExpired(true);
      else setStatus(failedStatus(t('setBundleFailed')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <AppText tone="muted">
        {tf('setExportCreated', { date: formatDateTime(bundle.createdAt, timeZone) })}
      </AppText>
      <AppText tone="muted">
        {tf('setExportReadySub', { expires: formatDateTime(bundle.expiresAt, timeZone) })}
      </AppText>
      <AppText variant="titleMedium">
        {tf('setExportFileCount', { count: formatNumber(files.length + 1) })}
      </AppText>
      <View style={{ gap: theme.spacing.xs }}>
        {bundle.manifest.entities.map((entity) => (
          <ListRow
            key={entity.file}
            title={entity.file}
            supporting={tf('setExportRows', { rows: formatNumber(entity.rows) })}
          />
        ))}
      </View>
      <StatusLine text={status.text} tone={status.tone} reference={status.reference} />
      <AppButton label={t('setSaveBundle')} loading={busy} onPress={() => void save()} />
    </View>
  );
}
