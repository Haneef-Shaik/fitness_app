import type { BodyMetric } from '@fitlog/domain';
import {
  formatDate,
  formatMeasure,
  formatNumber,
  lengthFromCm,
  t,
  tf,
  weightFromKg,
  type CopyKey,
  type MeasureUnit,
} from '@/lib/i18n';
import type { BodyField } from './body-model';

// How a body metric reads in the member's units (PRD 4.2): weight in kg or lb, lengths in cm or inches, body fat in %.

export interface Units {
  weightUnit: 'kg' | 'lb';
  lengthUnit: 'cm' | 'in';
}

export const fieldOf = (metric: BodyMetric): BodyField | string =>
  metric.startsWith('measurement:') ? metric.slice('measurement:'.length) : metric;

const NAMES: Record<BodyField, { title: CopyKey; lower: CopyKey }> = {
  weight: { title: 'bodyFieldWeight', lower: 'bodyNameWeight' },
  bodyFat: { title: 'bodyFieldBodyFat', lower: 'bodyNameBodyFat' },
  waist: { title: 'bodyFieldWaist', lower: 'bodyNameWaist' },
  chest: { title: 'bodyFieldChest', lower: 'bodyNameChest' },
  arm: { title: 'bodyFieldArm', lower: 'bodyNameArm' },
  thigh: { title: 'bodyFieldThigh', lower: 'bodyNameThigh' },
};
/** The field's name; a measurement key the app has no name for is shown as stored. */
export function fieldName(field: string, lower = false): string {
  const names = NAMES[field as BodyField];
  return names ? t(lower ? names.lower : names.title) : field;
}

/** The value in the member's unit and that unit; null unit means a percentage. */
export function metricFigure(metric: BodyMetric, value: number, units: Units) {
  if (metric === 'weight')
    return { value: weightFromKg(value, units.weightUnit), unit: units.weightUnit as MeasureUnit };
  if (metric === 'bodyFat') return { value, unit: null };
  return { value: lengthFromCm(value, units.lengthUnit), unit: units.lengthUnit as MeasureUnit };
}

export function metricText(metric: BodyMetric, value: number | null, units: Units): string {
  if (value === null) return t('notMeasured');
  const figure = metricFigure(metric, value, units);
  return figure.unit === null
    ? tf('percentValue', { value: formatNumber(figure.value, { maximumFractionDigits: 1 }) })
    : formatMeasure(figure.value, figure.unit);
}

/** A change with its sign: −2 kg, +0.5 cm. */
export function signedText(metric: BodyMetric, change: number, units: Units): string {
  const sign = change < 0 ? '−' : change > 0 ? '+' : '';
  return `${sign}${metricText(metric, Math.abs(change), units)}`;
}

export const fullDate = (date: string) => formatDate(date, 'full');
