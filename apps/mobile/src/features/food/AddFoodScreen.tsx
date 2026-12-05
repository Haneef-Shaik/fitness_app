import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { instantForDiaryDate, localDateAt, type Food } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { sendOperation } from '@/data/api';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Choice, Field, Header, Screen } from '@/ui';
import {
  failureOf,
  foodMealDraft,
  mealLogOperation,
  quickMealDraft,
  submitFoodOperation,
} from './food-commands';

const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const;

export function AddFoodScreen() {
  const { profile, store, data } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { category = 'breakfast', date = localDateAt(new Date(), profile.timezone) } =
    useLocalSearchParams<{ category?: string; date?: string }>();
  // The ids live in the draft, so a retry after a lost reply sends the same meal and operation: the server replays it.
  const draft = useDraft(`meal:${date}:${category}`, {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    at: new Date().toISOString(),
    label: '',
    kcal: '',
    protein: '',
    carbs: '',
    fat: '',
    fibre: '',
    quantity: '100',
    search: '',
  });
  const [mode, setMode] = useState<'search' | 'quick'>('quick');
  const [selected, setSelected] = useState<Food | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field: keyof typeof draft.value, value: string) =>
    draft.setValue((d) => ({ ...d, [field]: value, operation: Crypto.randomUUID() }));
  const needle = draft.value.search.toLowerCase();
  const results = data.foods.filter(
    (f) => !f.archived && [f.name, ...f.aliases].some((v) => v.toLowerCase().includes(needle)),
  );
  async function save() {
    setBusy(true);
    setError('');
    try {
      const when = {
        id: draft.value.id,
        category,
        consumedAt: instantForDiaryDate(date, profile.timezone, draft.value.at),
        localDate: date,
        timezone: profile.timezone,
      };
      const meal =
        mode === 'search' && selected
          ? foodMealDraft(when, selected, draft.value.quantity)
          : quickMealDraft(when, draft.value.label, draft.value);
      if (meal.source === 'quick' && Object.values(meal.nutrients).every((v) => v === null))
        throw new Error(t('nutritionRequired'));
      // The server prices a food from the exact version named and refuses without a connection; the draft stays until it accepts.
      await submitFoodOperation(
        store,
        sendOperation,
        mealLogOperation(profile.id, draft.value.operation, meal),
      );
      await draft.clear();
      router.back();
    } catch (e) {
      setError(failureOf(e).message || t('saveFailedDraft'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen>
      <Header title={t('addFood')} back />
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Choice
          label={t('quickAdd')}
          selected={mode === 'quick'}
          onPress={() => {
            setMode('quick');
            setSelected(null);
          }}
        />
        <Choice
          label={t('foodSearch')}
          selected={mode === 'search'}
          onPress={() => setMode('search')}
        />
      </View>
      {mode === 'search' ? (
        <>
          <Field
            label={t('foodSearch')}
            value={draft.value.search}
            onChangeText={(v) => set('search', v)}
          />
          {results.slice(0, 30).map((food) => (
            <Pressable key={food.id} onPress={() => setSelected(food)}>
              <Card tone={selected?.id === food.id ? 'tonal' : 'surface'}>
                <AppText>{food.name}</AppText>
                <AppText variant="caption" tone="muted">
                  {food.referenceQuantity} {food.referenceUnit}
                </AppText>
              </Card>
            </Pressable>
          ))}
          {selected && (
            <Field
              label={`${t('quantity')} (${selected.referenceUnit})`}
              value={draft.value.quantity}
              onChangeText={(v) => set('quantity', v)}
              inputMode="decimal"
            />
          )}
        </>
      ) : (
        <>
          <Field
            label={t('mealName')}
            value={draft.value.label}
            onChangeText={(v) => set('label', v)}
          />
          {NUTRIENTS.map((key) => (
            <Field
              key={key}
              label={t(key === 'kcal' ? 'calories' : key)}
              value={draft.value[key]}
              inputMode="decimal"
              onChangeText={(v) => set(key, v)}
            />
          ))}
          <AppText variant="caption" tone="muted">
            {t('quickAddHint')}
          </AppText>
        </>
      )}
      {!!(error || draft.storageError) && (
        <AppText tone="error">{error || t('saveFailedDraft')}</AppText>
      )}
      <AppButton
        label={t('save')}
        loading={busy}
        disabled={mode === 'search' && !selected}
        onPress={() => {
          void save();
        }}
      />
    </Screen>
  );
}
