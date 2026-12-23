import { useEffect, useRef, useState } from 'react';
import { Image } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { asFoodAiError } from '@/data/food-ai';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Header, Screen } from '@/ui';
import { categoryLabel } from '../food-categories';
import { AiGate } from './AiGate';
import { errorCopy } from './copy';
import { MealCamera } from './MealCamera';
import { pickPhoto, preparePhoto, type PreparedPhoto } from './photo-prepare';
import { useFoodAiClient } from './use-food-ai';

/** One picture waiting to be sent, with the ids every retry of this send reuses. */
interface Pending extends PreparedPhoto {
  readonly intentId: string;
  readonly analysisId: string;
  readonly operationId: string;
}
const newIds = () => ({
  intentId: Crypto.randomUUID(),
  analysisId: Crypto.randomUUID(),
  operationId: Crypto.randomUUID(),
});

/** H-09 Photograph a meal: take or choose, look at it, then send. Nothing is uploaded before "Send photo". */
export function FoodAiPhotoScreen() {
  const { profile, offline } = useMember();
  const router = useRouter();
  const client = useFoodAiClient();
  const { theme } = useTheme();
  const { category = 'breakfast', date = localDateAt(new Date(), profile.timezone) } =
    useLocalSearchParams<{ category?: string; date?: string }>();
  const [photo, setPhoto] = useState<Pending | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(0);
  // Keyed on the file, not the object: new ids for the same picture must not delete it.
  const previewUri = photo?.previewUri;
  const dispose = photo?.dispose;
  useEffect(() => () => dispose?.(), [previewUri]); // eslint-disable-line react-hooks/exhaustive-deps -- dispose belongs to the file: only a new previewUri may delete it
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const manual = () => router.replace({ pathname: '/food-quick', params: { category, date } });

  async function use(source: () => Promise<string | null>) {
    setError('');
    try {
      const uri = await source();
      if (!uri) return;
      // Prepared even if the screen has gone meanwhile: that is also what deletes the original, with its metadata.
      const prepared = await preparePhoto(uri);
      // Gone (back, or signed out): no effect will ever see this copy of the meal photo, so it goes now.
      if (!mounted.current) return prepared.dispose();
      setPhoto({ ...prepared, ...newIds() });
    } catch {
      setError(t('foodAiPhotoUnreadable'));
    }
  }

  async function send(pending: Pending) {
    setBusy(true);
    setError('');
    try {
      const assetId = await client.uploadPhoto(pending);
      const analysis = await client.submit({
        kind: 'photo',
        id: pending.analysisId,
        operationId: pending.operationId,
        assetId,
        date,
        category,
        timezone: profile.timezone,
      });
      router.replace({ pathname: '/food-ai-analysis', params: { id: analysis.id } });
    } catch (e) {
      const { code } = asFoodAiError(e);
      // A lapsed or refused reservation is closed on the server: the next send starts a new one.
      if (code === 'expired' || code === 'rejected') setPhoto({ ...pending, ...newIds() });
      if (code === 'consent_required' || code === 'pro_required') setGate((n) => n + 1);
      setError(t(errorCopy[code]));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header
        title={t('foodAiPhotoTitle')}
        back
        action={t('foodAiHistoryLink')}
        onAction={() => router.push('/food-ai-history')}
      />
      <AppText tone="muted">{tf('foodAddTo', { category: categoryLabel(category) })}</AppText>
      {offline && <Banner kind="offline" message={t('foodAiOffline')} />}
      <AiGate key={gate} onManual={manual}>
        <AppText variant="caption" tone="muted">
          {t('foodAiPhotoNotice')}
        </AppText>
        {photo ? (
          <>
            <Image
              source={{ uri: photo.previewUri }}
              accessibilityLabel={t('foodAiPhotoPreview')}
              resizeMode="contain"
              style={{ width: '100%', aspectRatio: 1, borderRadius: theme.radius.card }}
            />
            <AppText variant="caption" tone="muted">
              {t('foodAiNothingCounts')}
            </AppText>
            <AppButton
              label={t('foodAiPhotoSend')}
              loading={busy}
              onPress={() => void send(photo)}
            />
            <AppButton
              label={t('foodAiPhotoRetake')}
              variant="outline"
              disabled={busy}
              onPress={() => setPhoto(null)}
            />
          </>
        ) : (
          <>
            <MealCamera onTaken={(uri) => void use(async () => uri)} />
            <AppButton
              label={t('foodAiPhotoPick')}
              variant="secondary"
              onPress={() => void use(pickPhoto)}
            />
          </>
        )}
        {!!error && (
          <AppText tone="error" accessibilityRole="alert">
            {error}
          </AppText>
        )}
        <AppButton label={t('foodAiManual')} variant="outline" onPress={manual} />
      </AiGate>
    </Screen>
  );
}
