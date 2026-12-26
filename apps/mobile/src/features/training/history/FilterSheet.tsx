import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, DateField, Sheet } from '@/ui';
import { emptyFilter, type FilterOptions, type HistoryFilter } from './history-model';

const toggle = (list: readonly string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

/** F-02: dates (inclusive), plan day, exercise and muscle; OR inside a group, AND between groups (PRD 8.1). */
export function FilterSheet({
  visible,
  filter,
  options,
  oldest,
  newest,
  onApply,
  onDismiss,
}: {
  visible: boolean;
  filter: HistoryFilter;
  options: FilterOptions;
  /** The dates of the member's first and last finished workout: outside them there is nothing to find. */
  oldest: string;
  newest: string;
  onApply: (next: HistoryFilter) => void;
  onDismiss: () => void;
}) {
  const { theme } = useTheme();
  const [draft, setDraft] = useState(filter);
  const day = { openYear: Number(newest.slice(0, 4)), placeholder: t('trainFilterAnyDate') };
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
        <DateField
          {...day}
          label={t('trainFilterFrom')}
          value={draft.from ?? ''}
          min={oldest}
          max={draft.to ?? newest}
          onChange={(from) => setDraft({ ...draft, from })}
        />
        <DateField
          {...day}
          label={t('trainFilterTo')}
          value={draft.to ?? ''}
          min={draft.from ?? oldest}
          max={newest}
          onChange={(to) => setDraft({ ...draft, to })}
        />
        {(draft.from !== null || draft.to !== null) && (
          <Chip
            label={t('trainFilterClearDates')}
            icon="close"
            tone="neutral"
            onPress={() => setDraft({ ...draft, from: null, to: null })}
          />
        )}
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
        <AppButton label={t('trainFilterApply')} onPress={() => onApply(draft)} />
        <AppButton
          label={t('trainFilterClear')}
          variant="secondary"
          onPress={() => {
            setDraft(emptyFilter);
            onApply(emptyFilter);
          }}
        />
      </View>
    </Sheet>
  );
}
