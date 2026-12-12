import type { ConsentEvent } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, t, tf } from '@/lib/i18n';
import { AppText, Card, Header, Screen } from '@/ui';
import { latestConsent } from './account-api';
import { Eyebrow, RemoteView, useRemote } from './parts';

// Wrapped so that "no decision" (null) is data, not the loading state.
const loadAi = async () => ({ decision: await latestConsent('ai_processing') });

/**
 * K-08, reconciled to the AI permission (PRD 5.2, 10.2): the member's current ai_processing decision, off unless they
 * accepted it. Food AI is not in this version (AI-3, G15.api), so there is no switch to flip here yet, and no
 * allowance figures are shown.
 */
export function AiPermissionScreen() {
  const { profile } = useMember();
  const remote = useRemote(loadAi);
  return (
    <Screen>
      <Header title={t('setAiTitle')} back />
      <Eyebrow>{t('setEyebrowAi')}</Eyebrow>
      <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setAiTitle')}>
        {({ decision }) => <AiBody decision={decision} timeZone={profile.timezone} />}
      </RemoteView>
    </Screen>
  );
}

function AiBody({ decision, timeZone }: { decision: ConsentEvent | null; timeZone: string }) {
  const on = decision?.decision === 'accepted';
  return (
    <>
      <Card tone={on ? 'accent' : 'high'}>
        <AppText variant="label" tone="muted">
          {t('setAiStatus')}
        </AppText>
        <AppText variant="title">{on ? t('setOn') : t('setOff')}</AppText>
        <AppText tone="muted">
          {decision
            ? tf('setAiSince', { date: formatDateTime(decision.recordedAt, timeZone) })
            : t('setAiNever')}
        </AppText>
      </Card>
      <Card>
        <AppText variant="titleMedium">{t('setAiReviewTitle')}</AppText>
        <AppText tone="muted">{t('setAiReviewBody')}</AppText>
      </Card>
      <Card>
        <AppText variant="titleMedium">{t('setAiUnavailableTitle')}</AppText>
        <AppText tone="muted">{t('setAiUnavailableBody')}</AppText>
      </Card>
    </>
  );
}
