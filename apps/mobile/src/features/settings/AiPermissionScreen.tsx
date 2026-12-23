import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import type { AiFoodStatus, ConsentEvent } from '@fitlog/domain';
import { asFoodAiError, nativeFoodAi, type FoodAiErrorCode } from '@/data/food-ai';
import { useMember } from '@/data/MemberProvider';
import { errorCopy } from '@/features/food/ai/copy';
import { useRefocus } from '@/features/pro/use-refocus';
import { formatDateTime, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Dialog, Header, Screen } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { ShapeBadge } from '@/ui/ShapeBadge';
import { latestConsent, SettingsFailure } from './account-api';
import { Eyebrow, RemoteView, useRemote } from './parts';

interface AiPermission {
  readonly status: AiFoodStatus;
  /** The latest recorded decision, for its date; null when the member never decided, undefined when unreadable. */
  readonly decision: ConsentEvent | null | undefined;
}

// The date is a detail: failing to read it must neither hide the permission nor undo what the server recorded.
const decisionDate = () => latestConsent('ai_processing').catch(() => undefined);

/**
 * K-08, matched to the shipped food AI (PRD 5.2, 10.2): what it does, what is sent, and the permission, which is off
 * until the member allows it and can be withdrawn here. The server's answer is what counts: a change that did not
 * reach it leaves the screen as it was. A permission already given can be withdrawn even without the plan.
 */
export function AiPermissionScreen() {
  const { profile } = useMember();
  const [client] = useState(nativeFoodAi);
  const remote = useRemote(async (): Promise<AiPermission> => {
    try {
      const [status, decision] = await Promise.all([client.status(), decisionDate()]);
      return { status, decision };
    } catch (error) {
      const offline = asFoodAiError(error).code === 'offline';
      throw new SettingsFailure(offline ? 'offline' : 'unknown', error);
    }
  });
  // The plan may have changed on the paywall since this screen was last shown.
  useRefocus(remote.reload);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<FoodAiErrorCode | null>(null);

  async function decide(decision: 'accepted' | 'withdrawn') {
    setAsking(false);
    setBusy(true);
    setFailed(null);
    try {
      const status = await client.consent(decision);
      remote.replace({ status, decision: await decisionDate() });
    } catch (error) {
      setFailed(asFoodAiError(error).code);
      // The reply may have been lost after the server recorded the change: ask what it holds now.
      remote.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('setAiTitle')} back />
      <Eyebrow>{t('setEyebrowAi')}</Eyebrow>
      <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setAiTitle')}>
        {({ status, decision }) => (
          <>
            <StatusCard on={status.consented} decision={decision} timeZone={profile.timezone} />
            <HowItWorks />
            <Card>
              <AppText variant="titleMedium">{t('setAiSentTitle')}</AppText>
              <AppText tone="muted">{t('foodAiConsentBody')}</AppText>
            </Card>
            {!!failed && (
              <AppText tone="error" accessibilityRole="alert">
                {t(errorCopy[failed])}
              </AppText>
            )}
            <Actions
              status={status}
              busy={busy}
              onAllow={() => void decide('accepted')}
              onWithdraw={() => setAsking(true)}
            />
          </>
        )}
      </RemoteView>
      <Dialog
        visible={asking}
        title={t('setAiWithdrawTitle')}
        message={t('setAiWithdrawBody')}
        confirmLabel={t('setAiWithdrawConfirm')}
        cancelLabel={t('setAiKeepOn')}
        onConfirm={() => void decide('withdrawn')}
        onCancel={() => setAsking(false)}
      />
    </Screen>
  );
}

function StatusCard({
  on,
  decision,
  timeZone,
}: {
  on: boolean;
  decision: ConsentEvent | null | undefined;
  timeZone: string;
}) {
  const { theme } = useTheme();
  return (
    <Card tone={on ? 'accent' : 'high'}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <ShapeBadge icon={on ? 'check' : 'lock'} shape="cookie12" tone={on ? 'tonal' : 'neutral'} />
        <View style={{ flex: 1 }}>
          <AppText variant="label" tone="muted">
            {t('setAiStatus')}
          </AppText>
          <AppText variant="headline">{on ? t('setOn') : t('setOff')}</AppText>
          {decision !== undefined && (
            <AppText tone="muted">
              {decision
                ? tf('setAiSince', { date: formatDateTime(decision.recordedAt, timeZone) })
                : t('setAiNever')}
            </AppText>
          )}
        </View>
      </View>
    </Card>
  );
}

function HowItWorks() {
  const { theme } = useTheme();
  const steps: readonly (readonly [IconName, string, string])[] = [
    ['mic', t('setAiStepSend'), t('setAiStepSendBody')],
    ['edit', t('setAiStepCheck'), t('setAiStepCheckBody')],
    ['check', t('setAiStepConfirm'), t('setAiReviewBody')],
  ];
  return (
    <Card>
      <AppText variant="titleMedium">{t('setAiHowTitle')}</AppText>
      {steps.map(([icon, title, body]) => (
        <View key={title} style={{ flexDirection: 'row', gap: theme.spacing.md }}>
          <ShapeBadge icon={icon} shape="clover4" tone="coach" />
          <View style={{ flex: 1, gap: theme.spacing.xs }}>
            <AppText variant="titleMedium">{title}</AppText>
            <AppText tone="muted">{body}</AppText>
          </View>
        </View>
      ))}
    </Card>
  );
}

function Actions({
  status,
  busy,
  onAllow,
  onWithdraw,
}: {
  status: AiFoodStatus;
  busy: boolean;
  onAllow: () => void;
  onWithdraw: () => void;
}) {
  const router = useRouter();
  return (
    <>
      {!status.entitled && (
        <Card tone="high">
          <AppText variant="titleMedium">{t('foodAiProTitle')}</AppText>
          <AppText tone="muted">{t('foodAiProBody')}</AppText>
          <AppButton label={t('proSee')} onPress={() => router.push('/pro')} />
        </Card>
      )}
      {status.consented ? (
        <AppButton
          label={t('foodAiConsentWithdraw')}
          variant="outline"
          loading={busy}
          onPress={onWithdraw}
        />
      ) : (
        status.entitled && (
          <AppButton label={t('foodAiConsentAllow')} loading={busy} onPress={onAllow} />
        )
      )}
      <AppButton
        label={t('foodAiHistoryLink')}
        variant="secondary"
        onPress={() => router.push('/food-ai-history')}
      />
    </>
  );
}
