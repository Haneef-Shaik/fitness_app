import { useState } from 'react';
import { useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { AI_TEXT_MAX } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { asFoodAiError } from '@/data/food-ai';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Banner, Field, Header, Screen } from '@/ui';
import { categoryLabel } from '../food-categories';
import { useMealDestination } from '../useMealDestination';
import { AiGate } from './AiGate';
import { errorCopy } from './copy';
import { useFoodAiClient } from './use-food-ai';

/**
 * H-06 Describe a meal. The words are a draft kept on this device (offline or not) until the server accepts them; the
 * ids live in the draft, so sending again after a lost reply replays the same analysis.
 */
export function FoodAiDescribeScreen() {
  const { profile, offline } = useMember();
  const router = useRouter();
  const client = useFoodAiClient();
  const { category, date } = useMealDestination();
  // One draft a day, whichever meal it was typed for: the meal follows the clock, and the words must not vanish with it.
  const draft = useDraft(`ai-describe:${date}`, {
    category: category as string,
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    text: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Bumped when the server says the plan or permission changed, so the gate reads them again.
  const [gate, setGate] = useState(0);
  const manual = () => router.replace({ pathname: '/food-quick', params: { category, date } });

  async function send() {
    setBusy(true);
    setError('');
    // The same words for another meal are a new request.
    const { id, operation } =
      draft.value.category === category
        ? draft.value
        : { id: Crypto.randomUUID(), operation: Crypto.randomUUID() };
    draft.setValue((d) => ({ ...d, category, id, operation }));
    try {
      const analysis = await client.submit({
        kind: 'text',
        id,
        operationId: operation,
        text: draft.value.text.trim(),
        date,
        category,
        timezone: profile.timezone,
      });
      await draft.clear();
      router.replace({ pathname: '/food-ai-analysis', params: { id: analysis.id } });
    } catch (e) {
      const { code } = asFoodAiError(e);
      if (code === 'consent_required' || code === 'pro_required') setGate((n) => n + 1);
      setError(t(errorCopy[code]));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header
        title={t('foodAiDescribeTitle')}
        back
        action={t('foodAiHistoryLink')}
        onAction={() => router.push('/food-ai-history')}
      />
      <AppText tone="muted">{tf('foodAddTo', { category: categoryLabel(category) })}</AppText>
      {offline && <Banner kind="offline" message={t('foodAiOffline')} />}
      <AiGate key={gate} onManual={manual}>
        <Field
          label={t('foodAiDescribeLabel')}
          value={draft.value.text}
          multiline
          maxLength={AI_TEXT_MAX}
          onChangeText={(text) =>
            // New words are a new request: the server never swaps what an id already holds.
            draft.setValue({
              category,
              id: Crypto.randomUUID(),
              operation: Crypto.randomUUID(),
              text,
            })
          }
        />
        <AppText variant="caption" tone="muted">
          {t('foodAiDescribeExample')}
        </AppText>
        <AppText variant="caption" tone="muted">
          {t('foodAiNothingCounts')}
        </AppText>
        {!!(error || draft.storageError) && (
          <AppText tone="error" accessibilityRole="alert">
            {error || t('saveFailedDraft')}
          </AppText>
        )}
        <AppButton
          label={t('foodAiAnalyse')}
          loading={busy}
          disabled={!draft.value.text.trim()}
          onPress={() => void send()}
        />
        <AppButton label={t('foodAiManual')} variant="outline" onPress={manual} />
      </AiGate>
    </Screen>
  );
}
