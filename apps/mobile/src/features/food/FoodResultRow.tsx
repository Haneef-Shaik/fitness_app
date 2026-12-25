import type { Food } from '@fitlog/domain';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { ListRow } from '@/ui';
import { UNIT_COPY } from './portions';

/** One food in the search results. The list it is in carries the credit for values from Open Food Facts. */
export function FoodResultRow({
  food,
  onPress,
}: {
  readonly food: Food;
  readonly onPress: () => void;
}) {
  const per = tf('foodPer', {
    quantity: food.referenceQuantity,
    unit: t(UNIT_COPY[food.referenceUnit]),
  });
  return (
    <ListRow
      title={food.name}
      supporting={food.brand ? `${food.brand} · ${per}` : per}
      trailingText={formatMeasure(food.nutrients.kcal, 'kcal')}
      onPress={onPress}
    />
  );
}
