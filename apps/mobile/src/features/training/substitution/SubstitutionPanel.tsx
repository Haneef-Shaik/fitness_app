import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Exercise, WorkoutSession } from '@fitlog/domain';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, ShapeBadge, StatePanel } from '@/ui';
import { Ink } from '../parts/Ink';
import { movementOf } from './movement';
import { movementName, SubstituteCard } from './SubstituteCard';
import {
  defaultFilter,
  equipmentChoices,
  equipmentKey,
  substitutesFor,
  toggleIn,
} from './substitution-model';

/** How many suggestions show before the member asks for more. */
const SHOWN_FIRST = 4;

function ChipGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText variant="labelMedium" tone="muted">
        {title}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {children}
      </View>
    </View>
  );
}

/**
 * The top of the swap screen (PRD §24, TR11): substitutes filtered by equipment, movement and primary muscles, each with
 * why it fits. The member chooses; nothing changes until a button is pressed.
 */
export function SubstitutionPanel({
  current,
  library,
  sessions,
  performed,
  unit,
  today,
  onChoose,
}: {
  current: Exercise;
  /** One entry per exercise, at its newest version. */
  library: readonly Exercise[];
  sessions: readonly WorkoutSession[];
  /** Sets already logged on the exercise being replaced. */
  performed: number;
  unit: Parameters<typeof SubstituteCard>[0]['unit'];
  today: string;
  onChoose: (exercise: Exercise) => void;
}) {
  const { theme } = useTheme();
  const [filter, setFilter] = useState(() => defaultFilter(current));
  const [all, setAll] = useState(false);
  const movement = movementOf(current);
  // The library below re-renders on every search keystroke; the ranking reads the whole history.
  const found = useMemo(
    () => substitutesFor(current, library, filter, movementOf, sessions),
    [current, library, filter, sessions],
  );
  const muscle = (name: string) => {
    const muscles = toggleIn(filter.muscles, name);
    // With no muscle there is nothing to match on, so the last one stays selected.
    if (muscles.length) setFilter({ ...filter, muscles });
  };
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Card tone="accent" radius="hero">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
          <ShapeBadge icon="sync" shape="clover4" tone="neutral" />
          <Ink on="accent" variant="titleLarge" accessibilityRole="header" style={{ flex: 1 }}>
            {tf('subTitle', { name: current.name })}
          </Ink>
        </View>
        <Ink on="accent" variant="bodyMedium">
          {performed
            ? tf('subKeeps', { sets: formatCount('setCount', performed), name: current.name })
            : tf('subReplaces', { name: current.name })}
        </Ink>
      </Card>
      <ChipGroup title={t('subEquipment')}>
        {equipmentChoices(current, library, filter).map((name) => (
          <Chip
            key={name}
            label={name}
            tone="neutral"
            selected={!filter.equipmentOff.includes(equipmentKey(name))}
            onPress={() =>
              setFilter({
                ...filter,
                equipmentOff: toggleIn(filter.equipmentOff, equipmentKey(name)),
              })
            }
          />
        ))}
      </ChipGroup>
      {current.primaryMuscles.length > 1 && (
        <ChipGroup title={t('subMuscles')}>
          {current.primaryMuscles.map((name) => (
            <Chip
              key={name}
              label={name}
              tone="neutral"
              selected={filter.muscles.includes(name)}
              onPress={() => muscle(name)}
            />
          ))}
        </ChipGroup>
      )}
      {movement === null ? (
        <AppText variant="bodyMedium" tone="muted">
          {tf('subNoMovement', { name: current.name })}
        </AppText>
      ) : (
        <ChipGroup title={movementName(movement)}>
          <Chip
            label={t('subSameMovement')}
            tone="neutral"
            selected={filter.sameMovement}
            onPress={() => setFilter({ ...filter, sameMovement: !filter.sameMovement })}
          />
        </ChipGroup>
      )}
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('subSuggestions')}
      </AppText>
      {found.length === 0 ? (
        <StatePanel
          kind="filteredEmpty"
          title={t('subNoneTitle')}
          body={t(filter.sameMovement ? 'subNoneMovement' : 'subNoneBody')}
        />
      ) : (
        found
          .slice(0, all ? found.length : SHOWN_FIRST)
          .map((item, i) => (
            <SubstituteCard
              key={item.exercise.id}
              found={item}
              current={current}
              currentMovement={movement}
              unit={unit}
              today={today}
              top={i === 0}
              index={Math.min(i, SHOWN_FIRST)}
              onUse={() => onChoose(item.exercise)}
            />
          ))
      )}
      {!all && found.length > SHOWN_FIRST && (
        <AppButton label={t('subMore')} variant="outline" onPress={() => setAll(true)} />
      )}
    </View>
  );
}
