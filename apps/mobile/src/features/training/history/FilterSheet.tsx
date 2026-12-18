import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Field, Sheet } from '@/ui';
import { emptyFilter, type FilterOptions, type HistoryFilter } from './history-model';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v: string) =>
  v === '' || (DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)));
const toggle = (list: readonly string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

/** F-02: dates (inclusive), plan day, exercise and muscle; OR inside a group, AND between groups (PRD 8.1). */
export function FilterSheet({
  visible,
  filter,
  options,
  onApply,
  onDismiss,
}: {
  visible: boolean;
  filter: HistoryFilter;
  options: FilterOptions;
  onApply: (next: HistoryFilter) => void;
  onDismiss: () => void;
}) {
  const { theme } = useTheme();
  const [draft, setDraft] = useState(filter);
  const [bad, setBad] = useState(false);
  const apply = () => {
    if (!validDate(draft.from ?? '') || !validDate(draft.to ?? '')) return setBad(true);
    setBad(false);
    onApply({ ...draft, from: draft.from || null, to: draft.to || null });
  };
  const group = (
    label: string,
    items: { id: string; name: string }[],
    key: 'dayIds' | 'exerciseIds',
  ) =>
    items.length > 0 && (
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="label">{label}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {items.map((item) => (
            <Chip
              key={item.id}
              label={item.name}
              tone="neutral"
              selected={draft[key].includes(item.id)}
              onPress={() => setDraft({ ...draft, [key]: toggle(draft[key], item.id) })}
            />
          ))}
        </View>
      </View>
    );
  return (
    <Sheet
      visible={visible}
      title={t('trainFilters')}
      closeLabel={t('close')}
      onDismiss={onDismiss}
    >
      <View style={{ gap: theme.spacing.lg }}>
        <Field
          label={t('trainFilterFrom')}
          value={draft.from ?? ''}
          onChangeText={(from) => setDraft({ ...draft, from })}
          {...(bad && !validDate(draft.from ?? '') ? { error: t('trainFilterBadDate') } : {})}
          autoCapitalize="none"
        />
        <Field
          label={t('trainFilterTo')}
          value={draft.to ?? ''}
          onChangeText={(to) => setDraft({ ...draft, to })}
          {...(bad && !validDate(draft.to ?? '') ? { error: t('trainFilterBadDate') } : {})}
          autoCapitalize="none"
        />
        {group(t('trainFilterDays'), options.days, 'dayIds')}
        {group(t('trainFilterExercises'), options.exercises, 'exerciseIds')}
        {options.muscles.length > 0 && (
          <View style={{ gap: theme.spacing.sm }}>
            <AppText variant="label">{t('trainFilterMuscles')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
              {options.muscles.map((m) => (
                <Chip
                  key={m}
                  label={m}
                  tone="neutral"
                  selected={draft.muscles.includes(m)}
                  onPress={() => setDraft({ ...draft, muscles: toggle(draft.muscles, m) })}
                />
              ))}
            </View>
            <Chip
              label={t('trainFilterSecondary')}
              tone="neutral"
              selected={draft.includeSecondary}
              onPress={() => setDraft({ ...draft, includeSecondary: !draft.includeSecondary })}
            />
          </View>
        )}
        <AppButton label={t('trainFilterApply')} onPress={apply} />
        <AppButton
          label={t('trainFilterClear')}
          variant="secondary"
          onPress={() => {
            setDraft(emptyFilter);
            setBad(false);
            onApply(emptyFilter);
          }}
        />
      </View>
    </Sheet>
  );
}
