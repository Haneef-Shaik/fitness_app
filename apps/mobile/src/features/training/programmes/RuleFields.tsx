import { View } from 'react-native';
import { progressionKindsFor, type Exercise, type ProgressionKind } from '@fitlog/domain';
import { t, tf, unitLabel, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, Field } from '@/ui';
import { ruleKey } from '../logger/progression-model';
import { chooseKind, usesWeight, type RuleForm } from './rule-model';

const about: Readonly<Record<ProgressionKind, CopyKey>> = {
  linear: 'progressionAboutLinear',
  double: 'progressionAboutDouble',
  amrap: 'progressionAboutAmrap',
  timed: 'progressionAboutTimed',
  bodyweight: 'progressionAboutBodyweight',
};

/** AP-3: how this exercise's target moves. Only the rules that fit the exercise are offered. */
export function RuleFields({
  exercise,
  form,
  onChange,
}: {
  exercise: Exercise;
  form: RuleForm;
  onChange: (form: RuleForm) => void;
}) {
  const { theme } = useTheme();
  const kinds = progressionKindsFor(exercise);
  if (!kinds.length) return null;
  const unit = unitLabel(form.unit);
  const set = (key: 'step' | 'increment' | 'threshold' | 'longest') => (value: string) =>
    onChange({ ...form, [key]: value });
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('progressionRuleTitle')}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {(['', ...kinds] as const).map((kind) => (
          <Choice
            key={kind || 'none'}
            label={t(kind ? ruleKey[kind] : 'progressionRuleNone')}
            selected={form.kind === kind}
            onPress={() => onChange(chooseKind(form, kind, exercise.equipment))}
          />
        ))}
      </View>
      {form.kind !== '' && <AppText tone="muted">{t(about[form.kind])}</AppText>}
      {usesWeight(form.kind) && (
        <>
          <Field
            label={tf('progressionFieldStep', { unit })}
            value={form.step}
            onChangeText={set('step')}
            inputMode="decimal"
          />
          <Field
            label={tf('progressionFieldIncrement', { unit })}
            value={form.increment}
            onChangeText={set('increment')}
            inputMode="decimal"
          />
        </>
      )}
      {form.kind === 'amrap' && (
        <Field
          label={t('progressionFieldThreshold')}
          value={form.threshold}
          onChangeText={set('threshold')}
          inputMode="numeric"
        />
      )}
      {form.kind === 'timed' && (
        <Field
          label={t('progressionFieldLongest')}
          value={form.longest}
          onChangeText={set('longest')}
          inputMode="numeric"
        />
      )}
    </View>
  );
}
