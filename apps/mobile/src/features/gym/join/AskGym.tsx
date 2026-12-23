import { useState } from 'react';
import { SwitchRow } from '@/features/settings/parts';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Card, Screen, ShapeBadge } from '@/ui';

interface Props {
  gymName: string;
  busy: boolean;
  error: CopyKey | null;
  onSend: (shareEmail: boolean) => void;
  onDecline: () => void;
}

/**
 * G18.join: an account with no verified phone asks the gym to confirm it. Nothing is linked here. The email address is shared only if the
 * member turns the switch on, and it starts off.
 */
export function AskGym({ gymName, busy, error, onSend, onDecline }: Props) {
  const [shareEmail, setShareEmail] = useState(false);
  return (
    <Screen>
      <Card tone="accent" radius="hero">
        <ShapeBadge icon="fitness_center" shape="cookie12" tone="tonal" />
        <AppText variant="headline" accessibilityRole="header">
          {tf('joinAskTitle', { gym: gymName })}
        </AppText>
        <AppText>{t('joinAskBody')}</AppText>
      </Card>
      <SwitchRow
        title={t('joinAskShare')}
        supporting={t('joinAskShareBody')}
        value={shareEmail}
        onChange={setShareEmail}
        disabled={busy}
      />
      {error && (
        <AppText tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(error)}
        </AppText>
      )}
      <AppButton
        label={busy ? t('joinAskSending') : t('joinAskSend')}
        loading={busy}
        disabled={busy}
        onPress={() => onSend(shareEmail)}
      />
      <AppButton label={t('joinNotNow')} variant="outline" disabled={busy} onPress={onDecline} />
    </Screen>
  );
}
