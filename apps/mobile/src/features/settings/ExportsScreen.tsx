import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import type { AccountJob } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, Header, ListRow, Screen, StatePanel } from '@/ui';
import { listExports, requestExport } from './account-api';
import {
  NO_STATUS,
  RemoteView,
  RowIcon,
  StatusLine,
  failedStatus,
  useRemote,
  type ActionStatus,
} from './parts';

type JobView = { title: string; supporting: string; opens: string | null };

/** How one export job reads: only a finished, unexpired export opens. */
export function jobView(job: AccountJob, timeZone: string, now: number): JobView {
  const when = (instant: string | null) => (instant ? formatDateTime(instant, timeZone) : '');
  switch (job.status) {
    case 'queued':
    case 'running':
      return {
        title: t('setExportPreparing'),
        supporting: tf('setExportPreparingSub', { due: when(job.dueBy) }),
        opens: null,
      };
    case 'succeeded':
      if (job.exportId && job.expiresAt && Date.parse(job.expiresAt) > now)
        return {
          title: t('setExportReady'),
          supporting: tf('setExportReadySub', { expires: when(job.expiresAt) }),
          opens: job.exportId,
        };
      return { title: t('setExportExpired'), supporting: t('setExportRequestAgain'), opens: null };
    case 'cancelled':
      return {
        title: t('setExportCancelled'),
        supporting: t('setExportRequestAgain'),
        opens: null,
      };
    default:
      return { title: t('setExportFailed'), supporting: t('setExportRequestAgain'), opens: null };
  }
}

/** The account's exports (PRD 22.3): request one, follow it to ready, open it to save a copy. */
export function ExportsScreen() {
  const { profile } = useMember();
  const remote = useRemote(listExports);
  return (
    <Screen>
      <Header title={t('setExportsTitle')} back action={t('setRefresh')} onAction={remote.reload} />
      <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setExportsTitle')}>
        {(jobs) => (
          <ExportList
            jobs={jobs}
            timeZone={profile.timezone}
            now={remote.lastUpdated ?? 0}
            onRequested={remote.replace}
          />
        )}
      </RemoteView>
    </Screen>
  );
}

function ExportList({
  jobs,
  timeZone,
  now,
  onRequested,
}: {
  jobs: readonly AccountJob[];
  timeZone: string;
  /** When the list was loaded: expiry is judged as of the data shown. */
  now: number;
  onRequested: (next: AccountJob[]) => void;
}) {
  const { theme } = useTheme();
  const router = useRouter();
  // One operation ID per request: a retry after a failure reuses it, so the server never makes a second job.
  const [operationId, setOperationId] = useState(() => Crypto.randomUUID());
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  const [busy, setBusy] = useState(false);

  async function request() {
    setBusy(true);
    setStatus(NO_STATUS);
    try {
      const job = await requestExport(operationId);
      setOperationId(Crypto.randomUUID());
      onRequested([job, ...jobs.filter((j) => j.jobId !== job.jobId)]);
      setStatus({
        text: tf('setExportRequested', {
          due: job.dueBy ? formatDateTime(job.dueBy, timeZone) : '',
        }),
        tone: 'default',
      });
    } catch {
      setStatus(failedStatus(t('setActionFailed')));
    } finally {
      setBusy(false);
    }
  }

  const requestButton = (
    <AppButton label={t('setRequestExport')} loading={busy} onPress={() => void request()} />
  );
  if (jobs.length === 0)
    return (
      <View style={{ gap: theme.spacing.lg }}>
        <StatePanel kind="empty" title={t('setExportsEmpty')} body={t('setExportsEmptyBody')} />
        <StatusLine text={status.text} tone={status.tone} reference={status.reference} />
        {requestButton}
      </View>
    );
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <View style={{ gap: theme.spacing.xs }}>
        {jobs.map((job) => {
          const view = jobView(job, timeZone, now);
          const opens = view.opens;
          return (
            <ListRow
              key={job.jobId}
              title={view.title}
              supporting={view.supporting}
              leading={<RowIcon name={opens ? 'check_circle' : 'history'} />}
              {...(opens
                ? {
                    onPress: () =>
                      router.push({ pathname: '/account-export/[id]', params: { id: opens } }),
                  }
                : {})}
            />
          );
        })}
      </View>
      <StatusLine text={status.text} tone={status.tone} reference={status.reference} />
      {requestButton}
    </View>
  );
}
