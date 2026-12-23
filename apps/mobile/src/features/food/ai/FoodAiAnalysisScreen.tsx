import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { isOpenAnalysis, type AiAnalysis } from '@fitlog/domain';
import { asFoodAiError } from '@/data/food-ai';
import { t } from '@/lib/i18n';
import { AppButton, AppText, Card, Header, Screen, StatePanel } from '@/ui';
import { AiGate } from './AiGate';
import { errorCopy, failureReason } from './copy';
import { ReviewPanel } from './ReviewPanel';
import { useAnalysis } from './use-food-ai';

/** What the member sent, shown while it is processed and after a failure: the input is never lost. */
function SentText({ analysis }: { analysis: AiAnalysis }) {
  if (!analysis.text) return null;
  return (
    <Card>
      <AppText variant="label" tone="muted">
        {t('foodAiYouWrote')}
      </AppText>
      <AppText>{analysis.text}</AppText>
    </Card>
  );
}

/** H-07 processing and failure, H-08 review: one analysis, followed to its end. */
export function FoodAiAnalysisScreen() {
  const { id = '' } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { client, analysis, error, setAnalysis, reload } = useAnalysis(id);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  // Bumped when the server says the plan or permission changed, so the gate reads them again.
  const [gate, setGate] = useState(0);
  const [retryIds] = useState(() => ({ id: Crypto.randomUUID(), operation: Crypto.randomUUID() }));

  const diary = () => router.replace('/food');
  const manual = () =>
    router.replace({
      pathname: '/food-quick',
      params: analysis ? { category: analysis.category, date: analysis.date } : {},
    });

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setActionError('');
    try {
      await action();
    } catch (e) {
      const { code } = asFoodAiError(e);
      if (code === 'consent_required' || code === 'pro_required') setGate((n) => n + 1);
      setActionError(t(errorCopy[code]));
    } finally {
      setBusy(false);
    }
  }
  const retry = () =>
    act(async () => {
      const next = await client.retry(id, retryIds.id, retryIds.operation);
      router.replace({ pathname: '/food-ai-analysis', params: { id: next.id } });
    });
  const cancel = () => act(async () => setAnalysis(await client.cancel(id)));

  let body;
  if (!analysis) {
    body = error ? (
      <StatePanel
        kind="error"
        title={t(errorCopy[error])}
        action={{ label: t('foodAiRetry'), onPress: reload }}
        secondaryAction={{ label: t('foodAiManual'), onPress: manual }}
      />
    ) : (
      <StatePanel kind="loading" title={t('foodAiLoading')} />
    );
  } else if (isOpenAnalysis(analysis.status)) {
    body = (
      <>
        <StatePanel
          kind="loading"
          title={t('foodAiProcessingTitle')}
          body={t(analysis.cancelRequested ? 'foodAiCancelling' : 'foodAiProcessingBody')}
        />
        <SentText analysis={analysis} />
        {error && <AppText tone="muted">{t(errorCopy[error])}</AppText>}
        {!analysis.cancelRequested && (
          <AppButton
            label={t('foodAiCancel')}
            variant="outline"
            loading={busy}
            onPress={() => void cancel()}
          />
        )}
        <AppButton label={t('foodAiManual')} variant="secondary" onPress={manual} />
      </>
    );
  } else if (analysis.deleted) {
    body = (
      <StatePanel
        kind="empty"
        title={t('foodAiErrorNotFound')}
        action={{ label: t('foodAiManual'), onPress: manual }}
      />
    );
  } else if (analysis.status === 'ready') {
    body = (
      <ReviewPanel analysis={analysis} client={client} onChange={setAnalysis} onDone={diary} />
    );
  } else {
    const reason = failureReason(analysis.failureCode);
    const cancelled = analysis.status === 'cancelled';
    body = (
      <>
        <StatePanel
          kind="error"
          title={t(cancelled ? 'foodAiCancelled' : 'foodAiFailed')}
          body={[reason && !cancelled ? t(reason) : null, t('foodAiKept')]
            .filter(Boolean)
            .join(' ')}
          announce
        />
        <SentText analysis={analysis} />
        {/* Trying again is a new AI call, so it asks for the plan and the permission like the first one. */}
        <AiGate key={gate} onManual={manual}>
          <AppButton label={t('foodAiRetry')} loading={busy} onPress={() => void retry()} />
          <AppButton label={t('foodAiManual')} variant="secondary" onPress={manual} />
        </AiGate>
      </>
    );
  }

  return (
    <Screen>
      <Header
        title={t('foodAiReviewTitle')}
        back
        action={t('foodAiHistoryLink')}
        onAction={() => router.push('/food-ai-history')}
      />
      {body}
      {!!actionError && (
        <AppText tone="error" accessibilityRole="alert">
          {actionError}
        </AppText>
      )}
    </Screen>
  );
}
