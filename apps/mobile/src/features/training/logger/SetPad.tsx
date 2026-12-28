import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';
import type { PerformedSet, SessionInstance, WorkoutSession } from '@fitlog/domain';
import {
  formatDay,
  formatNumber,
  labelWithUnit,
  t,
  tf,
  unitLabel,
  type MeasureUnit,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Chip, Choice, Field, ShapeBadge } from '@/ui';
import { selectionColor } from '@/ui/selection';
import { useTextStyle } from '@/ui/text-style';
import { figureWidth, fitFigure } from './figure-fit';
import {
  estimatedMaxText,
  exerciseDone,
  liveSetsOf,
  setsTowardPlan,
  setValueText,
  type WeightUnit,
} from './logger-model';
import { stepDraft, type SetDraft, type StepField } from './set-draft';

const SET_TYPES = ['working', 'warmup', 'drop', 'failure'] as const;

/** The exercise hero: badge and name (E-03). Its equipment and muscles are under the pad, where they push nothing down. */
export function ExerciseHero({ instance }: { instance: SessionInstance }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
      <ShapeBadge icon="fitness_center" tone="accent" shape="cookie12" />
      <AppText variant="headlineSmall" accessibilityRole="header" style={{ flex: 1 }}>
        {instance.exercise.name}
      </AppText>
    </View>
  );
}

/** Logged sets as tonal chips (each opens its edit), then the set being entered, then the planned ones. */
export function SetChips({
  workout,
  instance,
  unit,
  current,
  onEdit,
}: {
  workout: WorkoutSession;
  instance: SessionInstance;
  unit: WeightUnit;
  current: boolean;
  onEdit: (set: PerformedSet) => void;
}) {
  const { theme } = useTheme();
  const logged = liveSetsOf(workout, instance.id);
  // While resting after the last planned set, no further set is announced: the next exercise comes then.
  const extra = !current && exerciseDone(workout, instance) ? 0 : 1;
  const left = (instance.prescription?.sets ?? 0) - setsTowardPlan(workout, instance.id);
  const upcoming = Array.from({ length: Math.max(left, extra) }, (_, i) => logged.length + i + 1);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
      {logged.map((s, i) => {
        const value = setValueText(s, instance.exercise, unit);
        return (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityLabel={tf('loggerSetDone', { n: formatNumber(i + 1), value })}
            onPress={() => onEdit(s)}
            style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
          >
            <Chip label={value} tone="tonal" icon="check" />
          </Pressable>
        );
      })}
      {upcoming.map((n, i) => (
        <View
          key={n}
          style={{
            minHeight: theme.dimensions.touchTarget,
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              minHeight: theme.dimensions.chipHeight,
              justifyContent: 'center',
              paddingHorizontal: theme.spacing.md,
              borderRadius: theme.radius.full,
              borderWidth: theme.dimensions.border,
              borderColor: current && i === 0 ? theme.colors.primary : theme.colors.surfaceHighest,
              backgroundColor: current && i === 0 ? undefined : theme.colors.surfaceHighest,
            }}
          >
            <AppText variant="labelMedium" tone={current && i === 0 ? 'accent' : 'default'}>
              {tf('loggerSetN', { n: formatNumber(n) })}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

function RoundStep({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: '-' | '+';
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: theme.dimensions.loggerSecondaryHeight,
        height: theme.dimensions.loggerSecondaryHeight,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.colors.outline : theme.colors.surfaceHighest,
      })}
    >
      <AppText variant="titleLarge" accessible={false}>
        {icon === '-' ? '−' : '+'}
      </AppText>
    </Pressable>
  );
}

/** One big figure the member can type into or step with − and +. */
function Dial({
  label,
  unit,
  value,
  onChange,
  onStep,
  testID,
}: {
  label: string;
  unit?: MeasureUnit;
  value: string;
  onChange: (value: string) => void;
  onStep: (direction: 1 | -1) => void;
  testID?: string;
}) {
  const { theme } = useTheme();
  const figure = useTextStyle('numberXL');
  const name = unit ? labelWithUnit(label, unit) : label;
  // What the field shows is its own: a keystroke is kept in the field at once, whatever the screen around it is doing, and the
  // screen is told. (A controlled field that waits for the screen to hand its value back can drop a key that arrives first when the
  // screen is slow to render. On the CPH2381 the typed 60 also showed as 0 with this fix in place, so a first key lost on the way
  // from the test driver to the keyboard is the likelier cause there; that is not proven, see docs/evidence/QA-3/README.md.) A value the screen changes by itself (a
  // step, a new prefill) replaces the text; the echo of what was typed does not.
  const [text, setText] = useState(value);
  const [width, setWidth] = useState(0);
  // What the figure may use: the tile less its padding and, for a weight, the unit beside it.
  const room = width - 2 * theme.spacing.md - (unit ? theme.spacing.xl : 0);
  const fitted = fitFigure(figure, text, room);
  const typed = useRef(value);
  useEffect(() => {
    if (value !== typed.current) {
      typed.current = value;
      setText(value);
    }
  }, [value]);
  const type = (next: string) => {
    typed.current = next;
    setText(next);
    onChange(next);
  };
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        flex: 1,
        minWidth: theme.dimensions.summaryMinWidth,
        alignItems: 'center',
        gap: theme.spacing.sm,
        padding: theme.spacing.md,
        borderRadius: theme.radius.list,
        backgroundColor: theme.colors.surfaceHigh,
      }}
    >
      <AppText variant="labelMedium" tone="muted">
        {label.toLocaleUpperCase()}
      </AppText>
      {/* The full figure's height even when it has shrunk, so both tiles' buttons stay level. */}
      <View
        testID="figure-row"
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: theme.spacing.xs,
          minHeight: figure.lineHeight,
        }}
      >
        <TextInput
          testID={testID}
          accessibilityLabel={name}
          value={text}
          onChangeText={type}
          // Where to type, never a value: an empty field still counts as empty (PRD 7.2).
          placeholder={formatNumber(0)}
          placeholderTextColor={theme.colors.onSurfaceVariant}
          inputMode="decimal"
          allowFontScaling={false}
          selectTextOnFocus
          selectionColor={selectionColor(theme.colors)}
          style={[
            fitted,
            Platform.OS === 'web' ? { width: figureWidth(fitted, text || formatNumber(0)) } : null,
            {
              color: theme.colors.onSurface,
              textAlign: 'center',
              minWidth: theme.dimensions.touchTarget,
            },
          ]}
        />
        {unit && (
          <AppText variant="titleMedium" tone="muted">
            {unitLabel(unit)}
          </AppText>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
        <RoundStep
          icon="-"
          label={tf('loggerDecrease', { field: label })}
          onPress={() => onStep(-1)}
        />
        <RoundStep
          icon="+"
          label={tf('loggerIncrease', { field: label })}
          onPress={() => onStep(1)}
        />
      </View>
    </View>
  );
}

export interface SetPadProps {
  instance: SessionInstance;
  draft: SetDraft;
  /** Edits the draft as it stands now, not as it was at the last render: two edits in one instant both land. */
  onEdit: (update: (draft: SetDraft) => SetDraft) => void;
  unit: WeightUnit;
  prior: { sets: readonly PerformedSet[]; localDate: string } | null;
  /** The day of this workout. */
  today: string;
  /** A set of the exercise is logged in this workout. */
  started: boolean;
  /** e1RM of the set being entered when it would beat the member's best; null otherwise. */
  recordPace: number | null;
}

/** E-03: the set being entered, big enough to hit one-handed. */
export function SetPad({
  instance,
  draft,
  onEdit,
  unit,
  prior,
  today,
  started,
  recordPace,
}: SetPadProps) {
  const { theme } = useTheme();
  const [details, setDetails] = useState(false);
  const { type } = instance.exercise;
  const lifts = type === 'resistance' || type === 'bodyweight';
  const step = (field: StepField) => (direction: 1 | -1) =>
    onEdit((current) => stepDraft(current, field, direction, unit));
  const set = (field: keyof SetDraft) => (value: string) =>
    onEdit((current) => ({ ...current, [field]: value }));
  const first = prior?.sets[0];
  // On an assisted machine the number is what takes weight off, not what is lifted.
  const assisted = instance.exercise.loadBasis === 'assistance';
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
        {lifts && (
          <Dial
            label={t(assisted ? 'loggerAssistance' : 'loggerWeight')}
            unit={unit}
            value={draft.load}
            onChange={set('load')}
            onStep={step('load')}
            testID="dial-load"
          />
        )}
        {lifts && (
          <Dial
            label={t('loggerReps')}
            value={draft.reps}
            onChange={set('reps')}
            onStep={step('reps')}
            testID="dial-reps"
          />
        )}
        {!lifts && (
          <Dial
            label={t('loggerTime')}
            unit="s"
            value={draft.duration}
            onChange={set('duration')}
            onStep={step('duration')}
            testID="dial-duration"
          />
        )}
        {type === 'distance' && (
          <Dial
            label={t('loggerDistance')}
            unit="m"
            value={draft.distance}
            onChange={set('distance')}
            onStep={step('distance')}
            testID="dial-distance"
          />
        )}
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.sm,
        }}
      >
        <AppText variant="bodyMedium" tone="muted" style={{ flexShrink: 1 }}>
          {first
            ? tf('loggerLastTimeOn', {
                value: setValueText(first, instance.exercise, unit),
                date: formatDay(prior.localDate, today),
              })
            : !started && t('noPrevious')}
        </AppText>
        {recordPace !== null && (
          <Chip
            tone="tonal"
            icon="trophy"
            label={tf('loggerRecordPace', {
              value: estimatedMaxText(recordPace, unit),
            })}
          />
        )}
      </View>
      <AppText variant="bodySmall" tone="muted">
        {tf('loggerPair', {
          first: instance.exercise.equipment,
          second: instance.exercise.primaryMuscles.join(', '),
        })}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: details }}
        accessibilityLabel={t(details ? 'loggerHideDetails' : 'loggerDetails')}
        onPress={() => setDetails((d) => !d)}
        style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
      >
        <AppText variant="label" tone="accent">
          {t(details ? 'loggerHideDetails' : 'loggerDetails')}
        </AppText>
      </Pressable>
      {details && (
        <View style={{ gap: theme.spacing.md }}>
          <AppText variant="labelMedium" tone="muted">
            {t('loggerSetType')}
          </AppText>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('loggerSetType')}
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
          >
            {SET_TYPES.map((v) => (
              <Choice
                key={v}
                label={t(v)}
                selected={draft.type === v}
                onPress={() => onEdit((current) => ({ ...current, type: v }))}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
            <View style={{ flex: 1 }}>
              <Field
                label={t('addRpe')}
                value={draft.rpe}
                onChangeText={set('rpe')}
                inputMode="decimal"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label={t('addRir')}
                value={draft.rir}
                onChangeText={set('rir')}
                inputMode="numeric"
              />
            </View>
          </View>
          <Field label={t('notes')} value={draft.notes} onChangeText={set('notes')} />
        </View>
      )}
    </View>
  );
}
