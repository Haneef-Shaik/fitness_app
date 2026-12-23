import type { Prescription, ProgressionKind, ProgressionRule } from '@fitlog/domain';
import type { WeightUnit } from '../logger/logger-model';

/** AP-3: the rule fields of the prescription sheet, as text while they are typed. */
export interface RuleForm {
  /** Empty for no rule. */
  kind: ProgressionKind | '';
  unit: WeightUnit;
  step: string;
  increment: string;
  threshold: string;
  longest: string;
}

/** PRD 24.1's default steps (2.5 kg a barbell, 1 kg a hand) and their pound plates. The member confirms by saving. */
const DEFAULT_STEPS: Readonly<Record<string, Readonly<Record<WeightUnit, string>>>> = {
  Barbell: { kg: '2.5', lb: '5' },
  Dumbbell: { kg: '1', lb: '2.5' },
};

export const defaultStep = (equipment: string, unit: WeightUnit) =>
  DEFAULT_STEPS[equipment]?.[unit] ?? '';

export const usesWeight = (kind: RuleForm['kind']) =>
  kind === 'linear' || kind === 'double' || kind === 'amrap';

const text = (value: number | null) => (value === null ? '' : String(value));
const num = (value: string) => (value.trim() === '' ? null : Number(value.replace(',', '.')));

export function ruleForm(prescription: Prescription | null, unit: WeightUnit): RuleForm {
  const rule = prescription?.progression;
  if (!rule) return { kind: '', unit, step: '', increment: '', threshold: '', longest: '' };
  return {
    kind: rule.kind,
    // A rule keeps the unit its numbers were typed in.
    unit: rule.incrementUnit,
    step: text(rule.step),
    increment: text(rule.increment),
    threshold: text(rule.threshold),
    longest: text(rule.maxSeconds),
  };
}

/** The form after the member picks a kind: a weight rule with no step yet is offered the usual one. */
export function chooseKind(form: RuleForm, kind: RuleForm['kind'], equipment: string): RuleForm {
  const step = usesWeight(kind) && !form.step ? defaultStep(equipment, form.unit) : form.step;
  return { ...form, kind, step };
}

/** The prescription with the form's rule, or with none; fields a kind does not use are left empty. */
export function withRule(prescription: Prescription, form: RuleForm): Prescription {
  const { progression: _old, ...rest } = prescription;
  if (!form.kind) return rest;
  const weighted = usesWeight(form.kind);
  const progression: ProgressionRule = {
    kind: form.kind,
    version: 1,
    increment: weighted ? num(form.increment) : null,
    step: weighted ? num(form.step) : null,
    incrementUnit: form.unit,
    threshold: form.kind === 'amrap' ? num(form.threshold) : null,
    maxSeconds: form.kind === 'timed' ? num(form.longest) : null,
  };
  return { ...rest, progression };
}
