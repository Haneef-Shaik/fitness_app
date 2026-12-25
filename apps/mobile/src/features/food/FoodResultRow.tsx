import type { Food } from '@fitlog/domain';
import { formatMeasure, formatNumber, t, tf } from '@/lib/i18n';
import { ListRow } from '@/ui';
import { UNIT_COPY } from './portions';
import type { LastPortion } from './recent-foods';

/** "2 × 1 piece" or "150 g": an amount as it was logged. */
function portionText({ portion, quantity, unit }: LastPortion): string {
  if (portion)
    return portion.count === 1 ? portion.name : `${formatNumber(portion.count)} × ${portion.name}`;
  const known = UNIT_COPY[unit as keyof typeof UNIT_COPY] ?? 'foodUnitServing';
  return `${formatNumber(quantity)} ${t(known)}`;
}

/**
 * One food in the search results: what the member had last time when they logged it lately, else its reference amount. The list it is in carries the credit for values from Open Food Facts.
 */
export function FoodResultRow({
  food,
  last,
  onPress,
}: {
  readonly food: Food;
  readonly last?: LastPortion | undefined;
  readonly onPress: () => void;
}) {
  const amount = last
    ? tf('foodLastPortion', { portion: portionText(last) })
    : tf('foodPer', {
        quantity: food.referenceQuantity,
        unit: t(UNIT_COPY[food.referenceUnit]),
      });
  return (
    <ListRow
      title={food.name}
      supporting={food.brand ? `${food.brand} · ${amount}` : amount}
      trailingText={formatMeasure(last ? last.kcal : food.nutrients.kcal, 'kcal')}
      onPress={onPress}
    />
  );
}
