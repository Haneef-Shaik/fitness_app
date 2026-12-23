import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useScreenEvent } from '@/data/analytics';
import { useMember } from '@/data/MemberProvider';
import { t, type CopyKey } from '@/lib/i18n';
import { AppButton, Banner, Header, Screen, StatePanel } from '@/ui';
import { ManagePro } from './ManagePro';
import { proViewOf, type ProView } from './model';
import { PaywallOffer } from './PaywallOffer';
import { usePro, type Pro, type ProOutcome } from './use-pro';

const OUTCOMES: Record<ProOutcome, { kind: 'success' | 'info' | 'error'; copy: CopyKey }> = {
  restored: { kind: 'success', copy: 'proRestored' },
  restoreNothing: { kind: 'info', copy: 'proRestoreNothing' },
  restoreFailed: { kind: 'error', copy: 'proRestoreFailed' },
  restoreConflict: { kind: 'error', copy: 'proConflictTitle' },
  buyFailed: { kind: 'error', copy: 'proBuyFailed' },
  manageFailed: { kind: 'error', copy: 'proManageFailed' },
};

const WAITING = {
  verifying: { title: 'proVerifyingTitle', body: 'proVerifyingBody' },
  pending: { title: 'proPendingTitle', body: 'proPendingBody' },
  conflict: { title: 'proConflictTitle', body: 'proConflictBody' },
  refused: { title: 'proRefusedTitle', body: 'proRefusedBody' },
} as const;

/** Pending, verifying, conflict and refused: nothing to buy here, only what is happening and what can be done. */
function Waiting({ pro, kind }: { pro: Pro; kind: keyof typeof WAITING }) {
  const router = useRouter();
  const copy = WAITING[kind];
  return (
    <>
      <StatePanel
        kind={kind === 'conflict' || kind === 'refused' ? 'error' : 'loading'}
        title={t(copy.title)}
        body={t(copy.body)}
        testID={`pro-${kind}`}
      />
      <AppButton
        label={t('proCheckAgain')}
        loading={pro.busy === 'check'}
        onPress={() => void pro.check()}
      />
      {pro.canRestore && (
        <AppButton
          label={t('proRestore')}
          variant="outline"
          loading={pro.busy === 'restore'}
          onPress={() => void pro.restore()}
        />
      )}
      {(kind === 'conflict' || kind === 'refused') && (
        <AppButton
          label={t('proOpenSettings')}
          variant="outline"
          onPress={() => router.push('/settings')}
        />
      )}
    </>
  );
}

function Body({ pro, view }: { pro: Pro; view: ProView }) {
  switch (view.kind) {
    case 'loading':
      return <StatePanel kind="loading" title={t('proLoading')} />;
    case 'unreadable':
      return (
        <StatePanel
          kind="error"
          title={t(view.error === 'offline' ? 'proStatusOffline' : 'proStatusFailed')}
          action={{ label: t('proRetry'), onPress: () => void pro.reload() }}
        />
      );
    case 'manage':
      return <ManagePro pro={pro} status={view.status} />;
    case 'offer':
      return <PaywallOffer pro={pro} ended={view.ended} />;
    default:
      return <Waiting pro={pro} kind={view.kind} />;
  }
}

/** PL-10: the member saw the paywall. Mounted once per opening, never for an account that already has Pro. */
function PaywallOpened({ userId }: { userId: string }) {
  useScreenEvent('paywall_opened', userId);
  return null;
}

/** P-01 to P-03 on one route: what the server says decides which is shown. */
export function ProScreen() {
  const { profile, offline } = useMember();
  const pro = usePro();
  const view = proViewOf(pro);
  const [sawPaywall, setSawPaywall] = useState(false);
  if (view.kind === 'offer' && !sawPaywall) setSawPaywall(true);
  const outcome = pro.outcome && OUTCOMES[pro.outcome];
  return (
    <Screen>
      <Header title={t('proTitle')} back />
      {offline && <Banner kind="offline" message={t('proStatusOffline')} />}
      {outcome && <Banner kind={outcome.kind} message={t(outcome.copy)} />}
      <Body pro={pro} view={view} />
      {sawPaywall && <PaywallOpened userId={profile.id} />}
    </Screen>
  );
}
