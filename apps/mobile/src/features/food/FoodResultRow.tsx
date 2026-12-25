import { View } from 'react-native';
import type { Food } from '@fitlog/domain';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { ListRow } from '@/ui';
import { ExternalLink } from './barcode/ExternalLink';
import { offPageOf } from './barcode/saved-food';

const UNIT = { g: 'unitG', ml: 'foodUnitMl', serving: 'foodUnitServing' } as const;

/** One food in the search results. Values from Open Food Facts carry its credit and a link to the product, as ODbL asks. */
export function FoodResultRow({
  food,
  onPress,
}: {
  readonly food: Food;
  readonly onPress: () => void;
}) {
  const per = tf('foodPer', {
    quantity: food.referenceQuantity,
    unit: t(UNIT[food.referenceUnit]),
  });
  const page = offPageOf(food);
  return (
    <View>
      <ListRow
        title={food.name}
        supporting={food.brand ? `${food.brand} · ${per}` : per}
        trailingText={formatMeasure(food.nutrients.kcal, 'kcal')}
        onPress={onPress}
      />
      {page && <ExternalLink label={t('packagedSource')} about={food.name} url={page} />}
    </View>
  );
}
