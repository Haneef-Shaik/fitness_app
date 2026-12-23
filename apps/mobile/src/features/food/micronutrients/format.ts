import {
  inUnit,
  MICRONUTRIENT_DISPLAY_UNIT,
  type MicronutrientAmount,
  type MicronutrientKey,
} from '@fitlog/domain';
import { formatNumber, t, type CopyKey } from '@/lib/i18n';

export const MICRONUTRIENT_LABEL: Readonly<Record<MicronutrientKey, CopyKey>> = {
  sodium: 'microSodium',
  potassium: 'microPotassium',
  calcium: 'microCalcium',
  iron: 'microIron',
  magnesium: 'microMagnesium',
  zinc: 'microZinc',
  vitaminA: 'microVitaminA',
  vitaminC: 'microVitaminC',
  vitaminD: 'microVitaminD',
  vitaminB12: 'microVitaminB12',
  folate: 'microFolate',
};

/** The unit a label prints this one in, in words. */
export const unitLabel = (key: MicronutrientKey) =>
  t(MICRONUTRIENT_DISPLAY_UNIT[key] === 'mg' ? 'microUnitMg' : 'microUnitUg');

const DECIMALS = 6;
const SMALLEST = 10 ** -DECIMALS;

/** Three figures, more decimals for a small amount; an amount too small to print reads "less than", never zero. */
function figure(value: number): string {
  if (value > 0 && value < SMALLEST)
    return `<${formatNumber(SMALLEST, { maximumFractionDigits: DECIMALS })}`;
  const digits = value === 0 ? 0 : 2 - Math.floor(Math.log10(value));
  return formatNumber(value, {
    maximumFractionDigits: Math.min(DECIMALS, Math.max(0, digits)),
  });
}

/** A value in the unit nutrition labels use for it. */
export function formatMicro(key: MicronutrientKey, value: MicronutrientAmount): string {
  return `${figure(inUnit(value, MICRONUTRIENT_DISPLAY_UNIT[key]))} ${unitLabel(key)}`;
}
