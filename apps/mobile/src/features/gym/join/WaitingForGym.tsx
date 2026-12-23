import { localDateAt } from '@fitlog/domain';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Card, Screen } from '@/ui';

export interface Waiting {
  readonly requestId: string;
  readonly gymName: string;
  readonly matchCode: string;
  readonly expiresAt: string;
}

interface Props {
  waiting: Waiting;
  busy: boolean;
  /** Said after a check found nothing new. */
  notice: CopyKey | null;
  error: CopyKey | null;
  onCheck: () => void;
  onWithdraw: () => void;
  onContinue: () => void;
}

/** The last day of the request, in the phone's own time zone. */
const lastDay = (expiresAt: string) =>
  formatDate(localDateAt(new Date(expiresAt), Intl.DateTimeFormat().resolvedOptions().timeZone));

/**
 * G18.join: the member shows this code to an owner or manager, who types it to confirm. It is grouped for reading aloud and announced
 * digit by digit. Leaving the screen changes nothing: the request stays open and this screen comes back.
 */
export function WaitingForGym(props: Props) {
  const { waiting, busy, notice, error, onCheck, onWithdraw, onContinue } = props;
  const { matchCode } = waiting;
  return (
    <Screen>
      <AppText variant="headline" accessibilityRole="header">
        {tf('joinWaitTitle', { gym: waiting.gymName })}
      </AppText>
      <AppText>{t('joinWaitBody')}</AppText>
      <Card tone="accent" radius="hero">
        <AppText variant="label">{t('joinWaitCodeLabel')}</AppText>
        <AppText
          variant="display"
          accessibilityLabel={`${t('joinWaitCodeLabel')}: ${[...matchCode].join(' ')}`}
        >
          {`${matchCode.slice(0, 3)} ${matchCode.slice(3)}`}
        </AppText>
      </Card>
      <AppText tone="muted">{tf('joinWaitUntil', { date: lastDay(waiting.expiresAt) })}</AppText>
      {notice && <AppText accessibilityLiveRegion="polite">{t(notice)}</AppText>}
      {error && (
        <AppText tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(error)}
        </AppText>
      )}
      <AppButton label={t('joinWaitCheck')} loading={busy} disabled={busy} onPress={onCheck} />
      <AppButton label={t('joinWaitBack')} variant="secondary" onPress={onContinue} />
      <AppButton
        label={t('joinWaitWithdraw')}
        variant="outline"
        disabled={busy}
        onPress={onWithdraw}
      />
    </Screen>
  );
}
