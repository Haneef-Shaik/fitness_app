import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import { localDateAt, type MealItem } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Choice, DateField, Sheet } from '@/ui';
import { showDiaryNotice } from './diary-notice';
import { categoryLabel } from './food-categories';
import { failureText, mealCopyOperation, submitFoodOperation } from './food-commands';
import { isDate, shiftDay } from './food-diary';
import { MealChips } from './MealChips';

type Scope = 'meal' | 'day';
type When = 'today' | 'tomorrow' | 'other';
/** A year either way: a copy is for a day the member is living through or planning. */
const COPY_RANGE_DAYS = 365;

export interface CopySheetProps {
  category: string;
  date: string;
  categories: readonly string[];
  onDismiss: () => void;
  onCopied: () => void;
}

/**
 * H-12 Copy: this meal or the whole day to another date, appended to what is there and never overwriting it. Each copy is
 * a new confirmed item; retrying one copy never doubles an entry (the ids come from the operation).
 */
export function CopySheet({ category, date, categories, onDismiss, onCopied }: CopySheetProps) {
  const { data, profile, store } = useMember();
  const { theme } = useTheme();
  const today = localDateAt(new Date(), profile.timezone);
  const [scope, setScope] = useState<Scope>('meal');
  const [when, setWhen] = useState<When>(date === today ? 'tomorrow' : 'today');
  const [other, setOther] = useState('');
  const [into, setInto] = useState<string>(category);
  const [operation, setOperation] = useState(() => Crypto.randomUUID());
  const [entity] = useState(() => Crypto.randomUUID());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const destination = when === 'today' ? today : when === 'tomorrow' ? shiftDay(today, 1) : other;
  const dateOk = isDate(destination);
  const live = (item: MealItem) => !item.deletedAt && item.localDate === date;
  const source = data.meals.filter((m) => live(m) && (scope === 'day' || m.category === category));
  const destinationCategory = scope === 'day' ? null : into;
  const occupied =
    dateOk &&
    data.meals.some(
      (m) =>
        !m.deletedAt &&
        m.localDate === destination &&
        (destinationCategory === null || m.category === destinationCategory),
    );
  const touch = () => setOperation(Crypto.randomUUID());

  async function copy() {
    setError('');
    setBusy(true);
    try {
      await submitFoodOperation(
        store,
        sendOperation,
        mealCopyOperation(profile.id, operation, entity, {
          sourceDate: date,
          sourceCategory: scope === 'day' ? null : category,
          destinationDate: destination,
          destinationCategory,
          timezone: profile.timezone,
        }),
      );
      showDiaryNotice({ kind: 'copied', ownerId: profile.id, date: destination });
      onCopied();
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  const count = source.length;
  const items = count === 1 ? t('foodMealItem') : tf('foodMealItems', { count });
  return (
    <Sheet
      visible
      title={tf('foodCopyTitle', { category: categoryLabel(category) })}
      closeLabel={t('close')}
      onDismiss={onDismiss}
      testID="copy-sheet"
    >
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Choice
          label={t('foodCopyThisMeal')}
          selected={scope === 'meal'}
          onPress={() => {
            touch();
            setScope('meal');
          }}
        />
        <Choice
          label={t('foodCopyWholeDay')}
          selected={scope === 'day'}
          onPress={() => {
            touch();
            setScope('day');
          }}
        />
      </View>
      <AppText variant="label" tone="muted">
        {t('foodCopyTo')}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        <Chip
          label={t('today')}
          selected={when === 'today'}
          onPress={() => {
            touch();
            setWhen('today');
          }}
        />
        <Chip
          label={t('foodCopyTomorrow')}
          selected={when === 'tomorrow'}
          onPress={() => {
            touch();
            setWhen('tomorrow');
          }}
        />
        <Chip
          label={t('foodCopyOtherDate')}
          selected={when === 'other'}
          onPress={() => {
            touch();
            setWhen('other');
          }}
        />
      </View>
      {when === 'other' && (
        <DateField
          label={t('foodCopyOtherDate')}
          value={other}
          placeholder={t('foodCopyPickDate')}
          openYear={Number(today.slice(0, 4))}
          min={shiftDay(today, -COPY_RANGE_DAYS)}
          max={shiftDay(today, COPY_RANGE_DAYS)}
          onChange={(v) => {
            touch();
            setOther(v);
          }}
        />
      )}
      {scope === 'meal' && (
        <MealChips
          label={t('foodCopyAs')}
          categories={categories}
          value={into}
          onChange={(name) => {
            touch();
            setInto(name);
          }}
        />
      )}
      {scope === 'day' && <AppText tone="muted">{t('foodCopyKeepEach')}</AppText>}
      {occupied && <AppText tone="muted">{t('foodCopyAppends')}</AppText>}
      {!!error && (
        <AppText tone="error" accessibilityRole="alert">
          {error}
        </AppText>
      )}
      <AppButton
        label={
          dateOk
            ? tf('foodCopyButton', { items, date: formatDate(destination, 'dayMonth') })
            : t('foodCopyBadDate')
        }
        icon="check"
        loading={busy}
        disabled={count === 0 || !dateOk}
        onPress={() => void copy()}
      />
    </Sheet>
  );
}
