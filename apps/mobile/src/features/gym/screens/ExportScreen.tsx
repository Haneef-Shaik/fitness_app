import { useState } from 'react';
import { Share } from 'react-native';
import {
  exportFile,
  getExport,
  lifecycleCommand,
  listExports,
  offboardPreview,
} from '@/data/gym-register-api';
import { formatDate, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { inr } from '../hooks';
import { commandErrorKey } from './command-error';
import { LoadGate, useLoad } from './use-load';

/** O-19: the owner's complete export (48-hour CSV bundle) and what offboarding would affect. Owner only (`export.all`). */
export function ExportScreen() {
  const { gym } = useGym();
  const exports = useLoad(() => listExports(gym.id), [gym.id]);
  const impact = useLoad(() => offboardPreview(gym.id), [gym.id]);
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; key: CopyKey } | null>(null);
  const [busy, setBusy] = useState(false);

  async function request() {
    setBusy(true);
    setMessage(null);
    try {
      await lifecycleCommand(gym.id, 'export.request', {});
      setMessage({ kind: 'success', key: 'ownExportRequested' });
      exports.reload();
    } catch (error) {
      setMessage({ kind: 'error', key: commandErrorKey(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('ownExportTitle')} back />
      <AppText tone="muted">{t('ownExportIntro')}</AppText>
      <AppText variant="caption" tone="muted">
        {tf('ownExportMoney', { zone: gym.timezone })}
      </AppText>
      <AppButton
        label={t('ownExportRequest')}
        loading={busy}
        onPress={() => {
          void request();
        }}
      />
      {message && <Banner kind={message.kind} message={t(message.key)} />}
      <LoadGate state={exports.state} onRetry={exports.reload}>
        {(list) => (
          <>
            {list.length === 0 && <StatePanel kind="empty" title={t('ownExportEmpty')} />}
            {list.map((item) => (
              <Card key={item.exportId}>
                <AppText variant="title">
                  {item.status === 'ready'
                    ? tf('ownExportReady', { date: formatDate(item.expiresAt.slice(0, 10)) })
                    : t('ownExportExpired')}
                </AppText>
                {item.status === 'ready' && (
                  <AppButton
                    label={t('ownExportFiles')}
                    variant="secondary"
                    onPress={() => setOpen(open === item.exportId ? null : item.exportId)}
                  />
                )}
                {open === item.exportId && <ExportFiles gymId={gym.id} exportId={item.exportId} />}
              </Card>
            ))}
          </>
        )}
      </LoadGate>
      <AppText variant="title">{t('ownExportOffboard')}</AppText>
      <AppText tone="muted">{t('ownExportOffboardHint')}</AppText>
      <LoadGate state={impact.state} onRetry={impact.reload}>
        {(data) => (
          <Card>
            <AppText>
              {tf('ownExportImpact', {
                members: data.members,
                receipts: data.receipts,
                due: inr(data.totalDuePaise),
              })}
            </AppText>
          </Card>
        )}
      </LoadGate>
    </Screen>
  );
}

function ExportFiles({ gymId, exportId }: { gymId: string; exportId: string }) {
  const view = useLoad(() => getExport(gymId, exportId), [gymId, exportId]);
  const [failed, setFailed] = useState(false);
  async function share(name: string) {
    setFailed(false);
    try {
      const file = await exportFile(gymId, exportId, name);
      await Share.share({ title: name, message: file.content });
    } catch {
      setFailed(true);
    }
  }
  return (
    <LoadGate state={view.state} onRetry={view.reload}>
      {(data) => (
        <>
          {(data.manifest?.files ?? []).map((file) => (
            <AppButton
              key={file.name}
              label={tf('ownExportShare', { name: file.name })}
              variant="outline"
              onPress={() => {
                void share(file.name);
              }}
            />
          ))}
          {failed && <Banner kind="error" message={t('ownErrGeneral')} />}
        </>
      )}
    </LoadGate>
  );
}
