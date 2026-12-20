import { useState } from 'react';
import { providerConfiguration, linkWithProvider } from '@/features/auth/provider-sign-in';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card } from '@/ui';
import { NO_STATUS, StatusLine, failedStatus, type ActionStatus } from './parts';

/** The native module's "no Google account on this phone" code (modules/fitlog-google-credential). */
const NO_ACCOUNT = 'ERR_NO_ACCOUNT';

/**
 * MB-1.google: links a Google account to the signed-in account, from Security settings. Drawn only when this build has a
 * Google source or the account already has Google linked. Accounts are never merged: a Google account that belongs to
 * another FitLog account is refused, and a cancelled picker changes nothing.
 */
export function LinkGoogleCard({ linked: alreadyLinked }: { linked: boolean }) {
  const [linked, setLinked] = useState(alreadyLinked);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  if (!linked && providerConfiguration()?.google === undefined) return null;

  async function link() {
    setBusy(true);
    setStatus(NO_STATUS);
    try {
      const outcome = await linkWithProvider('google');
      if (outcome.status === 'linked') setLinked(true);
      else if (outcome.status === 'already_linked')
        setStatus({ text: t('setLinkGoogleTaken'), tone: 'error' });
      else if (outcome.status !== 'cancelled') setStatus(failedStatus(t('setActionFailed')));
    } catch (failure) {
      const code = (failure as { code?: unknown } | null)?.code;
      setStatus(
        failedStatus(code === NO_ACCOUNT ? t('setLinkGoogleNoAccount') : t('setActionFailed')),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <AppText variant="titleMedium">{t('setProviderGoogle')}</AppText>
      {linked ? (
        <AppText tone="muted">{t('setLinkGoogleDone')}</AppText>
      ) : (
        <>
          <AppText tone="muted">{t('setLinkGoogleSub')}</AppText>
          <StatusLine text={status.text} tone={status.tone} reference={status.reference} />
          <AppButton
            label={t('setLinkGoogle')}
            variant="secondary"
            loading={busy}
            onPress={() => void link()}
          />
        </>
      )}
    </Card>
  );
}
