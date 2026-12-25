import { useState } from 'react';
import { View } from 'react-native';
import type { Prescription } from '@fitlog/domain';
import { KG_PER_LB, labelWithUnit, t, weightFromKg } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, Sheet } from '@/ui';
import type { WeightUnit } from '../logger/logger-model';
import { prescriptionProblem } from './programme-model';
import { RuleFields } from './RuleFields';
import { ruleForm, withRule, type RuleForm } from './rule-model';

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const text = (v: number | null) => (v === null ? '' : String(v));
const EMPTY = { sets: '', min: '', max: '', load: '', rest: '', duration: '', distance: '' };
type Form = typeof EMPTY;

const loadText = (kg: number | null, unit: WeightUnit) =>
  kg === null ? '' : String(Math.round(weightFromKg(kg, unit) * 100) / 100);

const formOf = (p: Prescription, unit: WeightUnit): Form => ({
  sets: text(p.sets),
  min: text(p.repsMin),
  max: text(p.repsMax),
  load: loadText(p.loadKg, unit),
  rest: text(p.restSeconds),
  duration: text(p.durationSeconds),
  distance: text(p.distanceMetres),
});

/** The target as typed. An untouched weight keeps its exact stored value: showing it in pounds must not nudge it. */
function edit(p: Prescription, form: Form, unit: WeightUnit): Prescription {
  const typed = num(form.load);
  const loadKg =
    form.load === loadText(p.loadKg, unit)
      ? p.loadKg
      : typed === null || unit === 'kg'
        ? typed
        : typed * KG_PER_LB;
  return {
    ...p,
    sets: Number(form.sets),
    repsMin: Number(form.min),
    repsMax: Number(form.max),
    loadKg,
    restSeconds: Number(form.rest),
    durationSeconds: num(form.duration),
    distanceMetres: num(form.distance),
  };
}

/**
 * C-07: the target for one exercise of a plan day: sets, reps, weight and rest, asking only for what the exercise uses. The
 * optional progression rule (AP-3) is a step further in. PRD 6.2's ranges are checked before it is kept.
 */
export function PrescriptionSheet({
  prescription,
  unit,
  onSave,
  onDismiss,
}: {
  prescription: Prescription | null;
  /** The member's weight unit, which weights are entered in. Null: this plan carries no rules (gym templates, in kg). */
  unit: WeightUnit | null;
  onSave: (next: Prescription) => void;
  onDismiss: () => void;
}) {
  const { theme } = useTheme();
  const shownUnit = unit ?? 'kg';
  const [form, setForm] = useState(EMPTY);
  const [rule, setRule] = useState<RuleForm>(() => ruleForm(null, shownUnit));
  const [shown, setShown] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  if (prescription && shown !== prescription.id) {
    setShown(prescription.id);
    setForm(formOf(prescription, shownUnit));
    setRule(ruleForm(prescription, shownUnit));
    setAdvanced(Boolean(prescription.progression));
  }
  const edited = prescription ? edit(prescription, form, shownUnit) : null;
  const next = edited && unit !== null ? withRule(edited, rule) : edited;
  const problem = next ? prescriptionProblem(next) : null;
  const type = prescription?.exercise.type;
  const byTime = type === 'timed' || type === 'distance';
  const field = (key: keyof Form, label: string, inputMode: 'numeric' | 'decimal' = 'numeric') => (
    <View style={{ flex: 1 }}>
      <Field
        label={label}
        value={form[key]}
        onChangeText={(v) => setForm({ ...form, [key]: v })}
        inputMode={inputMode}
      />
    </View>
  );
  const row = {
    flexDirection: 'row' as const,
    alignItems: 'flex-end' as const,
    gap: theme.spacing.md,
  };
  const close = () => {
    setTried(false);
    setShown(null);
  };
  return (
    <Sheet
      visible={prescription !== null}
      title={prescription?.exercise.name ?? t('trainEditPrescription')}
      closeLabel={t('close')}
      onDismiss={() => {
        close();
        onDismiss();
      }}
      footer={
        <>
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
              close();
              onSave(next);
            }}
          />
        </>
      }
    >
      <View style={row}>
        {field('sets', t('setCount'))}
        {byTime ? (
          field('duration', t('durationSeconds'))
        ) : (
          <>
            {field('min', t('trainRxMinReps'))}
            {field('max', t('maximumReps'))}
          </>
        )}
      </View>
      {type === 'distance' && (
        <View style={row}>{field('distance', t('distanceMetres'), 'decimal')}</View>
      )}
      <View style={row}>
        {field('load', labelWithUnit(t('load'), shownUnit), 'decimal')}
        {field('rest', t('restSeconds'))}
      </View>
      <AppText variant="caption" tone="muted">
        {t('planTargetHint')}
      </AppText>
      {prescription && unit !== null && advanced && (
        <RuleFields exercise={prescription.exercise} form={rule} onChange={setRule} />
      )}
      {prescription && unit !== null && !advanced && (
        <AppButton
          label={t('planAutoProgress')}
          variant="outline"
          onPress={() => setAdvanced(true)}
        />
      )}
    </Sheet>
  );
}
