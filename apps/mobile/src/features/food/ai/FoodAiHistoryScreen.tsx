import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { isOpenAnalysis, type AiAnalysis } from '@fitlog/domain';
import { asFoodAiError, type FoodAiErrorCode } from '@/data/food-ai';
import { formatDate, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Dialog, Header, ListRow, Screen, StatePanel } from '@/ui';
import { errorCopy, statusCopy } from './copy';
import { useAiStatus, useFoodAiClient } from './use-food-ai';

/** H-18 AI history: what was asked, what came of it, deleting one, and turning the permission off. */
export function FoodAiHistoryScreen() {
  const client = useFoodAiClient();
  const router = useRouter();
  const { theme } = useTheme();
  const { status, reload: reloadStatus } = useAiStatus();
  const [items, setItems] = useState<readonly AiAnalysis[] | null>(null);
  const [error, setError] = useState<FoodAiErrorCode | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await client.list());
      setError(null);
    } catch (e) {
      setError(asFoodAiError(e).code);
    }
  }, [client]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await load();
      reloadStatus();
    } catch (e) {
      setError(asFoodAiError(e).code);
    }
  }
  const visible = items?.filter((a) => !a.deleted) ?? [];

  return (
    <Screen>
      <Header title={t('foodAiHistoryTitle')} back />
      {!!error && (
        <AppText tone="error" accessibilityRole="alert">
          {t(errorCopy[error])}
        </AppText>
      )}
      {!items && !error && <StatePanel kind="loading" title={t('foodAiLoading')} />}
      {items && visible.length === 0 && (
        <StatePanel
          kind="empty"
          title={t('foodAiHistoryEmpty')}
          body={t('foodAiHistoryEmptyBody')}
        />
      )}
      {visible.map((a) => (
        <View key={a.id} style={{ gap: theme.spacing.xs }}>
          <ListRow
            title={a.text ?? t('foodAiPhotoRow')}
            supporting={`${formatDate(a.date)} · ${t(statusCopy(a))}`}
            onPress={() => router.push({ pathname: '/food-ai-analysis', params: { id: a.id } })}
          />
          {!isOpenAnalysis(a.status) && (
            <AppButton
              label={t('foodAiDelete')}
              variant="outline"
              onPress={() => setDeleting(a.id)}
            />
          )}
        </View>
      ))}
      {status?.consented && (
        <AppButton
          label={t('foodAiConsentWithdraw')}
          variant="outline"
          onPress={() => void run(() => client.consent('withdrawn'))}
        />
      )}
      {status && !status.consented && <AppText tone="muted">{t('foodAiConsentOff')}</AppText>}
      <Dialog
        visible={!!deleting}
        title={t('foodAiDeleteTitle')}
        message={t('foodAiDeleteBody')}
        confirmLabel={t('foodAiDelete')}
        cancelLabel={t('close')}
        onConfirm={() => {
          const id = deleting;
          setDeleting(null);
          if (id) void run(() => client.remove(id));
        }}
        onCancel={() => setDeleting(null)}
      />
    </Screen>
  );
}
