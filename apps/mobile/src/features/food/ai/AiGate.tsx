import type { ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card, StatePanel } from '@/ui';
import { errorCopy } from './copy';
import { useAiStatus } from './use-food-ai';

/**
 * What stands between a member and an AI entry point: the plan (locked state), then their permission (disclosure). The
 * manual way to add food is offered in every state, and the children (the form) show only when both hold.
 */
export function AiGate({ onManual, children }: { onManual: () => void; children: ReactNode }) {
  const { status, error, allow, reload } = useAiStatus();
  const manual = { label: t('foodAiManual'), onPress: onManual };
  // Without a connection the form still shows what was typed; the server decides again when it is sent.
  if (!status && error === 'offline') return <>{children}</>;
  if (!status) {
    return error ? (
      <StatePanel
        kind="error"
        title={t(errorCopy[error])}
        action={{ label: t('foodAiRetry'), onPress: reload }}
        secondaryAction={manual}
      />
    ) : (
      <StatePanel kind="loading" title={t('foodAiLoading')} secondaryAction={manual} />
    );
  }
  if (!status.entitled) {
    return (
      <StatePanel
        kind="unauthorized"
        title={t('foodAiProTitle')}
        body={t('foodAiProBody')}
        action={manual}
        testID="food-ai-locked"
      />
    );
  }
  if (!status.consented) {
    return (
      <Card>
        <AppText variant="titleMedium">{t('foodAiConsentTitle')}</AppText>
        <AppText>{t('foodAiConsentBody')}</AppText>
        {!!error && (
          <AppText tone="error" accessibilityRole="alert">
            {t(errorCopy[error])}
          </AppText>
        )}
        <AppButton label={t('foodAiConsentAllow')} onPress={() => void allow()} />
        <AppButton label={t('foodAiManual')} variant="outline" onPress={onManual} />
      </Card>
    );
  }
  return <>{children}</>;
}
