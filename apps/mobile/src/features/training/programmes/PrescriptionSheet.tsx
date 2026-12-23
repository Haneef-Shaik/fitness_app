import { useState } from 'react';
import { View } from 'react-native';
import type { Prescription } from '@fitlog/domain';
import { labelWithUnit, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Sheet } from '@/ui';
import type { WeightUnit } from '../logger/logger-model';
import { prescriptionProblem } from './programme-model';
import { RuleFields } from './RuleFields';
import { ruleForm, withRule, type RuleForm } from './rule-model';

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const text = (v: number | null) => (v === null ? '' : String(v));

/**
 * C-07: the prescription of one exercise in a plan day, with its optional progression rule (AP-3). PRD 6.2's ranges are
 * checked before it is kept.
 */
export function PrescriptionSheet({
  prescription,
  unit,
  onSave,
  onDismiss,
}: {
  prescription: Prescription | null;
  /** The member's weight unit: the one a new rule's step is entered in. Null: this plan carries no rules (gym templates). */
  unit: WeightUnit | null;
  onSave: (next: Prescription) => void;
  onDismiss: () => void;
}) {
  const { theme } = useTheme();
  const [form, setForm] = useState({
    sets: '',
    min: '',
    max: '',
    load: '',
    rest: '',
    duration: '',
    distance: '',
  });
  const ruleUnit = unit ?? 'kg';
  const [rule, setRule] = useState<RuleForm>(() => ruleForm(null, ruleUnit));
  const [shown, setShown] = useState<string | null>(null);
  if (prescription && shown !== prescription.id) {
    setShown(prescription.id);
    setForm({
      sets: text(prescription.sets),
      min: text(prescription.repsMin),
      max: text(prescription.repsMax),
      load: text(prescription.loadKg),
      rest: text(prescription.restSeconds),
      duration: text(prescription.durationSeconds),
      distance: text(prescription.distanceMetres),
    });
    setRule(ruleForm(prescription, ruleUnit));
  }
  const edited = prescription
    ? {
        ...prescription,
        sets: Number(form.sets),
        repsMin: Number(form.min),
        repsMax: Number(form.max),
        loadKg: num(form.load),
        restSeconds: Number(form.rest),
        durationSeconds: num(form.duration),
        distanceMetres: num(form.distance),
      }
    : null;
  const next = edited && unit !== null ? withRule(edited, rule) : edited;
  const [tried, setTried] = useState(false);
  const problem = next ? prescriptionProblem(next) : null;
  const timed =
    prescription?.exercise.type === 'timed' || prescription?.exercise.type === 'distance';
  const set = (key: keyof typeof form) => (v: string) => setForm({ ...form, [key]: v });
  return (
    <Sheet
      visible={prescription !== null}
      title={prescription?.exercise.name ?? t('trainEditPrescription')}
      closeLabel={t('close')}
      onDismiss={() => {
        setTried(false);
        setShown(null);
        onDismiss();
      }}
    >
      <View style={{ gap: theme.spacing.md }}>
        <Field
          label={t('setCount')}
          value={form.sets}
          onChangeText={set('sets')}
          inputMode="numeric"
        />
        <Field
          label={t('trainRxMinReps')}
          value={form.min}
          onChangeText={set('min')}
          inputMode="numeric"
        />
        <Field
          label={t('maximumReps')}
          value={form.max}
          onChangeText={set('max')}
          inputMode="numeric"
        />
        <Field
          label={labelWithUnit(t('load'), 'kg')}
          value={form.load}
          onChangeText={set('load')}
          inputMode="decimal"
        />
        <Field
          label={t('restSeconds')}
          value={form.rest}
          onChangeText={set('rest')}
          inputMode="numeric"
        />
        {timed && (
          <Field
            label={t('durationSeconds')}
            value={form.duration}
            onChangeText={set('duration')}
            inputMode="numeric"
          />
        )}
        {prescription?.exercise.type === 'distance' && (
          <Field
            label={t('distanceMetres')}
            value={form.distance}
            onChangeText={set('distance')}
            inputMode="decimal"
          />
        )}
        {prescription && unit !== null && (
          <RuleFields exercise={prescription.exercise} form={rule} onChange={setRule} />
        )}
        {tried && problem && (
          <AppText tone="error" accessibilityLiveRegion="polite">
            {t(problem)}
          </AppText>
        )}
        <AppButton
          label={t('save')}
          onPress={() => {
            if (!next) return;
            if (prescriptionProblem(next)) return setTried(true);
            setTried(false);
            setShown(null);
            onSave(next);
          }}
        />
      </View>
    </Sheet>
  );
}
