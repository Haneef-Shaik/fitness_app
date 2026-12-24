import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Chip, Field, Icon, Sheet } from '@/ui';
import { muscleKey, noFilter, REGIONS, type LibraryFilter, type RegionId } from './library-model';

const REGION_COPY = {
  chest: 'trainRegionChest',
  back: 'trainRegionBack',
  legs: 'trainRegionLegs',
  shoulders: 'trainRegionShoulders',
  arms: 'trainRegionArms',
  core: 'trainRegionCore',
} as const satisfies Record<RegionId, string>;

/** A muscle with a body part's own name is that chip in the row; a second one in the sheet would only repeat it. */
const namesRegion = (muscle: string) => REGIONS.some((r) => r.id === muscleKey(muscle));

const toggle = (list: readonly string[], v: string) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

export interface LibraryFiltersProps {
  filter: LibraryFilter;
  onChange: (next: LibraryFilter) => void;
  equipment: readonly string[];
  muscles: readonly string[];
  /** Choosing for a workout or a plan never offers archived exercises. */
  archivedOffered: boolean;
  /** How many exercises the filters leave. */
  count: number;
}

/**
 * D-01's filters (Figma 39:1624): a search field with a filter button, then one row of body parts that scrolls sideways,
 * so the list starts near the top of the screen. Equipment, single muscles and the archived switch are in a sheet; what is
 * chosen there leads the row, where a press removes it.
 */
export function LibraryFilters({
  filter,
  onChange,
  equipment,
  muscles,
  archivedOffered,
  count,
}: LibraryFiltersProps) {
  const { theme } = useTheme();
  const { spacing, dimensions } = theme;
  const [open, setOpen] = useState(false);
  const drop = (key: 'equipment' | 'muscles', value: string) =>
    onChange({ ...filter, [key]: toggle(filter[key], value) });
  const toggleArchived = () => onChange({ ...filter, showArchived: !filter.showArchived });
  const on = filter.equipment.length + filter.muscles.length + (filter.showArchived ? 1 : 0);

  const narrowed = filter.region !== null || filter.equipment.length + filter.muscles.length > 0;

  // A filter chosen in the sheet: the cross and the spoken label both say that pressing takes it off.
  const removable = (key: string, label: string, remove: () => void) => (
    <Chip
      key={key}
      label={label}
      accessibilityLabel={tf('trainLibRemove', { name: label })}
      tone="accent"
      icon="close"
      onPress={remove}
    />
  );

  const group = (title: string, key: 'equipment' | 'muscles', values: readonly string[]) => (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {title}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {values.map((value) => (
          <Chip
            key={value}
            label={value}
            tone="neutral"
            selected={filter[key].includes(value)}
            onPress={() => drop(key, value)}
          />
        ))}
      </View>
    </View>
  );

  return (
    <View style={{ gap: spacing.sm }}>
      <Field
        label={t('trainLibSearch')}
        value={filter.search}
        onChangeText={(search) => onChange({ ...filter, search })}
        autoCapitalize="none"
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={on ? tf('trainLibFiltersOn', { count: on }) : t('trainLibFilters')}
            onPress={() => setOpen(true)}
            style={{
              width: dimensions.touchTarget,
              height: dimensions.touchTarget,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="filter_list" role={on ? 'primary' : 'onSurfaceVariant'} />
          </Pressable>
        }
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: spacing.sm }}
      >
        {filter.equipment.map((value) =>
          removable(`e-${value}`, value, () => drop('equipment', value)),
        )}
        {filter.muscles.map((value) =>
          removable(`m-${value}`, value, () => drop('muscles', value)),
        )}
        {filter.showArchived && removable('archived', t('trainLibShowArchived'), toggleArchived)}
        <Chip
          label={t('trainRegionAll')}
          tone="neutral"
          selected={!narrowed}
          onPress={() => onChange({ ...filter, region: null, equipment: [], muscles: [] })}
        />
        {REGIONS.map(({ id }) => (
          <Chip
            key={id}
            label={t(REGION_COPY[id])}
            tone="neutral"
            selected={filter.region === id}
            onPress={() => onChange({ ...filter, region: filter.region === id ? null : id })}
          />
        ))}
      </ScrollView>
      <Sheet
        visible={open}
        title={t('trainLibFilters')}
        closeLabel={t('close')}
        onDismiss={() => setOpen(false)}
        testID="library-filters"
        footer={
          <>
            <AppButton
              label={tf('trainLibShowCount', { count: formatCount('exerciseCount', count) })}
              onPress={() => setOpen(false)}
            />
            <AppButton
              label={t('trainFilterClear')}
              variant="outline"
              onPress={() => onChange({ ...noFilter, search: filter.search })}
            />
          </>
        }
      >
        {group(t('trainLibEquipment'), 'equipment', equipment)}
        {group(
          t('trainLibMuscles'),
          'muscles',
          muscles.filter((m) => !namesRegion(m)),
        )}
        {archivedOffered && (
          <Chip
            label={t('trainLibShowArchived')}
            tone="streak"
            selected={filter.showArchived}
            onPress={toggleArchived}
          />
        )}
      </Sheet>
    </View>
  );
}
