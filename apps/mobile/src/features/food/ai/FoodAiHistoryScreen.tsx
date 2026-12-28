import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { isOpenAnalysis, type AiAnalysis } from '@fitlog/domain';
import { asFoodAiError, type FoodAiErrorCode } from '@/data/food-ai';
import { useMember } from '@/data/MemberProvider';
import { formatDate, formatDateTime, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Dialog, Header, ListRow, Screen, StatePanel } from '@/ui';
import { errorCopy, statusCopy } from './copy';
import { useAiStatus, useFoodAiClient } from './use-food-ai';

/** H-18 AI history: what was asked, what came of it, deleting one, and turning the permission off. */
export function FoodAiHistoryScreen() {
  const client = useFoodAiClient();
  const router = useRouter();
  const { store, profile } = useMember();
  const { theme } = useTheme();
  const { status, reload: reloadStatus } = useAiStatus();
  const [items, setItems] = useState<readonly AiAnalysis[] | null>(null);
  const [error, setError] = useState<FoodAiErrorCode | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    client.list().then(
      (list) => live && setItems(list),
      (e: unknown) => live && setError(asFoodAiError(e).code),
    );
    return () => {
      live = false;
    };
  }, [client]);

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      setItems(await client.list());
      setError(null);
      reloadStatus();
    } catch (e) {
      setError(asFoodAiError(e).code);
    }
  }
  const visible = items?.filter((a) => !a.deleted) ?? [];
  const empty = !!items && visible.length === 0;
  const off = !!status && !status.consented;
  // PRD 10.1: status, when, which model, whether the photo is still kept, and how many items were added.
  const about = (a: AiAnalysis) =>
    [
      formatDate(a.date),
      t(statusCopy(a)),
      tf('foodAiSentAt', { when: formatDateTime(a.acceptedAt, profile.timezone) }),
      a.model ? tf('foodAiModel', { model: `${a.model} ${a.promptVersion ?? ''}`.trim() }) : null,
      a.kind === 'photo' ? t(a.assetId ? 'foodAiPhotoKept' : 'foodAiPhotoGone') : null,
      a.confirmed.length ? tf('foodAiItemsAdded', { count: String(a.confirmed.length) }) : null,
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <Screen>
      <Header title={t('foodAiHistoryTitle')} back />
      {!!error && (
        <AppText tone="error" accessibilityRole="alert">
          {t(errorCopy[error])}
        </AppText>
      )}
      {!items && !error && <StatePanel kind="loading" title={t('foodAiLoading')} />}
      {empty && (
        <StatePanel
          kind="empty"
          title={t('foodAiHistoryEmpty')}
          body={t(off ? 'foodAiConsentOff' : 'foodAiHistoryEmptyBody')}
        />
      )}
      {visible.map((a) => (
        <View key={a.id} style={{ gap: theme.spacing.xs }}>
          <ListRow
            title={a.text ?? t('foodAiPhotoRow')}
            supporting={about(a)}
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
      {off && !empty && <AppText tone="muted">{t('foodAiConsentOff')}</AppText>}
      <Dialog
        visible={!!deleting}
        title={t('foodAiDeleteTitle')}
        message={t('foodAiDeleteBody')}
        confirmLabel={t('foodAiDelete')}
        cancelLabel={t('close')}
        onConfirm={() => {
          const id = deleting;
          setDeleting(null);
          if (id)
            void run(async () => {
              await client.remove(id);
              await store.saveDraft(`ai-review:${id}`, null);
            });
        }}
        onCancel={() => setDeleting(null)}
      />
    </Screen>
  );
}
