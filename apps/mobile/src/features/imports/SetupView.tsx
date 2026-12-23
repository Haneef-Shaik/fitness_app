import { useState } from 'react';
import { View } from 'react-native';
import type { ImportDistanceUnit, ImportRowError, ImportWeightUnit } from '@fitlog/domain';
import { formatNumber, t, tf, unitLabel } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Choice, Field, ListRow } from '@/ui';
import { ExerciseSheet } from './ExerciseSheet';
import { ROW_REASON, SOURCE_LABEL, TYPE_LABEL } from './import-model';
import type { HistoryImportFlow } from './use-history-import';

const WEIGHTS: readonly ImportWeightUnit[] = ['kg', 'lb'];
const DISTANCES: readonly ImportDistanceUnit[] = ['km', 'mi', 'm'];
const SHOWN_ERRORS = 20;
const SHOWN_NAMES = 30;

function Picks<T extends ImportWeightUnit | ImportDistanceUnit>({
  question,
  values,
  value,
  onPick,
}: {
  question: string;
  values: readonly T[];
  value: T;
  onPick: (next: T) => void;
}) {
  const { theme } = useTheme();
  return (
    <>
      <AppText>{question}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {values.map((v) => (
          <Choice key={v} label={unitLabel(v)} selected={v === value} onPress={() => onPick(v)} />
        ))}
      </View>
    </>
  );
}

/** The unit the file states, or the question when it does not (nothing is guessed). */
function Units({ flow }: { flow: HistoryImportFlow }) {
  const { stated } = flow.file!;
  return (
    <Card>
      <AppText variant="title">{t('impUnits')}</AppText>
      {stated.weight ? (
        <AppText>{tf('impWeightStated', { unit: unitLabel(stated.weight) })}</AppText>
      ) : (
        <Picks
          question={t('impWeightChoose')}
          values={WEIGHTS}
          value={flow.units.weight}
          onPick={flow.setWeight}
        />
      )}
      {stated.distance && !stated.needsDistance && (
        <AppText>{tf('impDistanceStated', { unit: unitLabel(stated.distance) })}</AppText>
      )}
      {stated.needsDistance && (
        <Picks
          question={t('impDistanceChoose')}
          values={DISTANCES}
          value={flow.units.distance}
          onPick={flow.setDistance}
        />
      )}
    </Card>
  );
}

/** A zone under one name: Asia/Calcutta and Asia/Kolkata are the same place. */
function canonicalZone(zone: string): string {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone.trim() }).resolvedOptions().timeZone;
  } catch {
    return zone;
  }
}

function Zone({ flow }: { flow: HistoryImportFlow }) {
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offered = !!device && canonicalZone(device) !== canonicalZone(flow.zone);
  return (
    <Card>
      <Field
        label={t('impZone')}
        value={flow.zone}
        onChangeText={flow.setZone}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {offered && (
        <Chip label={tf('impZoneDevice', { zone: device })} onPress={() => flow.setZone(device)} />
      )}
    </Card>
  );
}

function Exercises({ flow }: { flow: HistoryImportFlow }) {
  const [mapping, setMapping] = useState<string | null>(null);
  const [shown, setShown] = useState(SHOWN_NAMES);
  const target = (name: string): string => {
    const choice = flow.choices[name];
    if (!choice || choice.kind === 'skip') return t('impMapSkip');
    if (choice.kind === 'create') return tf('impMapNew', { type: t(TYPE_LABEL[choice.type]) });
    const held = flow.exercises.find((e) => e.id === choice.exerciseId);
    return tf('impMapExisting', { name: held?.name ?? name });
  };
  const load = (name: string): string | null => {
    const choice = flow.choices[name];
    if (choice?.kind !== 'create') return null;
    return t(choice.type === 'resistance' ? 'impLoadTotal' : 'impLoadNone');
  };
  return (
    <>
      <AppText variant="title">{t('impExercises')}</AppText>
      <AppText tone="muted">{t('impExercisesBody')}</AppText>
      {flow.names.slice(0, shown).map(({ name }) => (
        <ListRow
          key={name}
          title={name}
          supporting={[target(name), load(name)].filter(Boolean).join(' · ')}
          onPress={() => setMapping(name)}
        />
      ))}
      {flow.names.length > shown && (
        <AppButton
          label={t('impMore')}
          variant="outline"
          onPress={() => setShown((n) => n + SHOWN_NAMES)}
        />
      )}
      <ExerciseSheet
        name={mapping}
        choice={mapping ? flow.choices[mapping] : undefined}
        exercises={flow.exercises}
        onDismiss={() => setMapping(null)}
        onPick={(name, choice) => {
          flow.choice(name, choice);
          setMapping(null);
        }}
      />
    </>
  );
}

function RowErrors({ errors, skipped }: { errors: readonly ImportRowError[]; skipped: number }) {
  return (
    <>
      {skipped > 0 && (
        <AppText variant="caption" tone="muted">
          {tf('impRowsSkipped', { count: formatNumber(skipped) })}
        </AppText>
      )}
      {errors.length > 0 && (
        <Card>
          <AppText variant="title" tone="error">
            {tf('impRowErrors', { count: formatNumber(errors.length) })}
          </AppText>
          {errors.slice(0, SHOWN_ERRORS).map((e) => (
            <AppText key={`${e.row}-${e.code}`} variant="caption">
              {tf('impRowError', { row: formatNumber(e.row), reason: t(ROW_REASON[e.code]) })}
            </AppText>
          ))}
        </Card>
      )}
    </>
  );
}

/** What was read from the file and what the member can change before it is checked against their history. */
export function SetupView({ flow }: { flow: HistoryImportFlow }) {
  const file = flow.file!;
  const draft = flow.draft!;
  const food = file.source === 'food_csv';
  const sets = flow.names.reduce((n, x) => n + x.sets.length, 0);
  return (
    <>
      <Card tone="high">
        <AppText variant="title">
          {tf('impFound', { source: t(SOURCE_LABEL[file.source]), name: file.name })}
        </AppText>
        <AppText>
          {food
            ? tf('impFoundMeals', { count: formatNumber(draft.payload?.meals.length ?? 0) })
            : tf('impFoundWorkouts', {
                workouts: formatNumber(draft.payload?.workouts.length ?? 0),
                sets: formatNumber(sets),
              })}
        </AppText>
        <AppText tone="accent">{t('impNotSaved')}</AppText>
      </Card>
      {food ? (
        <AppText tone="muted">{t('impZoneFile')}</AppText>
      ) : (
        <>
          <Units flow={flow} />
          <Zone flow={flow} />
          <Exercises flow={flow} />
        </>
      )}
      <RowErrors errors={draft.errors} skipped={draft.skipped} />
    </>
  );
}
