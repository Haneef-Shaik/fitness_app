import { Pressable, View } from 'react-native';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, Field, Icon } from '@/ui';
import { spaceKey } from '@/ui/space-key';
import type { IconName } from '@/ui/icon-glyphs';
import { OptionCard } from './AuthParts';
import {
  heightOf,
  toggleEquipment,
  type Activity,
  type Equipment,
  type Experience,
  type Goal,
  type SetupForm,
  type WeightUnit,
} from './setup-plan';

// The questions of each personal setup screen. They only show the form and report a change; PersonalSetup saves.

interface FieldsProps {
  form: SetupForm;
  onChange: (change: Partial<SetupForm>) => void;
}

const EXPERIENCES: readonly [Experience, CopyKey, CopyKey, IconName][] = [
  ['new', 'authExpNew', 'authExpNewBody', 'fitness_center'],
  ['returning', 'authExpReturning', 'authExpReturningBody', 'trophy'],
  ['experienced', 'authExpExperienced', 'authExpExperiencedBody', 'star'],
];
const WEIGHT_UNITS: readonly [WeightUnit, CopyKey][] = [
  ['kg', 'authUnitKg'],
  ['lb', 'authUnitLb'],
];
const EQUIPMENT: readonly [Equipment, CopyKey, CopyKey?][] = [
  ['full_gym', 'authEquipFull', 'authEquipFullBody'],
  ['machines', 'authEquipMachines'],
  ['barbell', 'authEquipBarbell'],
  ['dumbbells', 'authEquipDumbbells'],
  ['bodyweight', 'authEquipBodyweight'],
];
const GOALS: readonly [Goal, CopyKey, IconName][] = [
  ['muscle', 'authGoalMuscle', 'fitness_center'],
  ['fat_loss', 'authGoalFatLoss', 'local_fire_department'],
  ['strength', 'authGoalStrength', 'bolt'],
  ['fitness', 'authGoalFitness', 'monitoring'],
  ['consistency', 'authGoalConsistency', 'calendar_month'],
];
const ACTIVITIES: readonly [Activity, CopyKey, CopyKey][] = [
  ['low', 'authActLow', 'authActLowBody'],
  ['moderate', 'authActModerate', 'authActModerateBody'],
  ['high', 'authActHigh', 'authActHighBody'],
];
const DAY_COUNTS = [1, 2, 3, 4, 5, 6, 7] as const;

export function TrainingFields({ form, onChange }: FieldsProps) {
  const { theme } = useTheme();
  return (
    <>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('authExpTitle')}
        style={{ gap: theme.spacing.md }}
      >
        {EXPERIENCES.map(([id, title, body, icon]) => (
          <OptionCard
            key={id}
            icon={icon}
            title={t(title)}
            body={t(body)}
            selected={form.experience === id}
            onPress={() => onChange({ experience: id })}
          />
        ))}
      </View>
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="label">{t('authWeightUnit')}</AppText>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('authWeightUnit')}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
        >
          {WEIGHT_UNITS.map(([unit, label]) => (
            <Choice
              key={unit}
              label={t(label)}
              selected={form.weightUnit === unit}
              onPress={() => onChange({ weightUnit: unit })}
            />
          ))}
        </View>
        <AppText tone="muted" variant="caption">
          {t('authUnitNote')}
        </AppText>
      </View>
    </>
  );
}

export function ScheduleFields({ form, onChange }: FieldsProps) {
  const { theme } = useTheme();
  return (
    <>
      <AppText variant="label">{t('authDaysPick')}</AppText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('authDaysPick')}
        // Seven across on every phone: a week reads as one row, never six and one.
        style={{ flexDirection: 'row', gap: theme.spacing.xs }}
      >
        {DAY_COUNTS.map((count) => (
          <DayCount
            key={count}
            count={count}
            selected={form.trainingDays === count}
            onPress={() => onChange({ trainingDays: count })}
          />
        ))}
      </View>
      {form.trainingDays !== null && <DaysSummary days={form.trainingDays} />}
      <AppText variant="label">{t('authEquipTitle')}</AppText>
      <View style={{ gap: theme.spacing.md }}>
        {EQUIPMENT.map(([id, title, body]) => (
          <OptionCard
            key={id}
            multiple
            title={t(title)}
            {...(body ? { body: t(body) } : {})}
            selected={form.equipment.includes(id)}
            onPress={() => onChange({ equipment: toggleEquipment(form.equipment, id) })}
          />
        ))}
      </View>
    </>
  );
}

export function GoalFields({ form, onChange }: FieldsProps) {
  const { theme } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('authGoalTitle')}
      style={{ gap: theme.spacing.md }}
    >
      {GOALS.map(([id, title, icon]) => (
        <OptionCard
          key={id}
          icon={icon}
          title={t(title)}
          selected={form.goal === id}
          onPress={() => onChange({ goal: id })}
        />
      ))}
    </View>
  );
}

export function BodyFields({ form, onChange }: FieldsProps) {
  const { theme } = useTheme();
  return (
    <>
      <Field
        label={t('authHeightCm')}
        value={form.heightCm}
        onChangeText={(heightCm) => onChange({ heightCm })}
        inputMode="decimal"
        {...(heightOf(form.heightCm) === undefined ? { error: t('authHeightInvalid') } : {})}
      />
      <AppText variant="label">{t('authActivityTitle')}</AppText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('authActivityTitle')}
        style={{ gap: theme.spacing.md }}
      >
        {ACTIVITIES.map(([id, title, body]) => (
          <OptionCard
            key={id}
            title={t(title)}
            body={t(body)}
            selected={form.activity === id}
            onPress={() => onChange({ activity: id })}
          />
        ))}
      </View>
    </>
  );
}

/** One count of training days, drawn as a round button. The chosen one is lime and ringed, so colour is not the only sign. */
function DayCount({
  count,
  selected,
  onPress,
}: {
  count: number;
  selected: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const side = theme.dimensions.buttonHeight;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={String(count)}
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      {...spaceKey(onPress)}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        maxWidth: side,
        minHeight: side,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: theme.dimensions.focusRing,
        borderColor: selected ? theme.colors.primary : 'transparent',
        backgroundColor: selected
          ? theme.colors.primaryContainer
          : theme.colors[pressed ? 'surfaceHighest' : 'surfaceHigh'],
      })}
    >
      <AppText
        variant="label"
        style={{ color: theme.colors[selected ? 'onPrimaryContainer' : 'onSurface'] }}
      >
        {String(count)}
      </AppText>
    </Pressable>
  );
}

/** The weekly goal the chosen count makes, in a soft card with a calendar glyph. */
function DaysSummary({ days }: { days: number }) {
  const { theme } = useTheme();
  return (
    <View
      testID="days-summary"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.md,
        padding: theme.spacing.lg,
        borderRadius: theme.radius.list,
        backgroundColor: theme.colors.secondaryContainer,
      }}
    >
      <Icon name="calendar_month" role="onSecondaryContainer" />
      <AppText variant="label" style={{ flex: 1, color: theme.colors.onSecondaryContainer }}>
        {tf('authDaysCount', { count: days })}
      </AppText>
    </View>
  );
}
