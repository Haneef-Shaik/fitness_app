import { View } from 'react-native';
import type { Food } from '@fitlog/domain';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Banner, StatePanel } from '@/ui';
import type { BarcodeProduct } from '../barcode/off-product';
import { productFood } from '../barcode/saved-food';
import type { ProductIds } from '../barcode/useProductIds';
import { FoodResultRow } from '../FoodResultRow';
import type { PackagedRow } from './packaged-food';
import type { PackagedSearch } from './usePackagedSearch';

/** Packaged products under the results on the device, each with its credit and a link to its page in Open Food Facts. */
export function PackagedResults({
  search,
  rows,
  offline,
  ownerId,
  idsFor,
  onPick,
}: {
  readonly search: PackagedSearch;
  readonly rows: readonly PackagedRow[];
  readonly offline: boolean;
  readonly ownerId: string;
  /** The screen's own, because these results come and go with the search and the ids must not. */
  readonly idsFor: (code: string) => ProductIds;
  /** `ids` is null for a food the member already has: there is nothing to save before it is logged. */
  readonly onPick: (food: Food, ids: ProductIds | null) => void;
}) {
  const { theme } = useTheme();
  const pick = (product: BarcodeProduct) => {
    const ids = idsFor(product.code);
    onPick(productFood(product, ids.foodId, ownerId), ids);
  };
  if (offline)
    return (
      <AppText variant="caption" tone="muted">
        {t('packagedOffline')}
      </AppText>
    );
  if (search.status === 'loading')
    return <StatePanel kind="loading" title={t('packagedLooking')} />;
  if (search.status === 'failed')
    return (
      <Banner
        kind="error"
        message={t('packagedFailed')}
        actionLabel={t('packagedRetry')}
        onAction={search.retry}
      />
    );
  if (!rows.length) return null;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="label" tone="muted" accessibilityRole="header">
        {t('packagedTitle')}
      </AppText>
      {rows.map((row) =>
        row.kind === 'saved' ? (
          <FoodResultRow key={row.food.id} food={row.food} onPress={() => onPick(row.food, null)} />
        ) : (
          // The id is only a placeholder for drawing the row: the food gets its own when it is picked.
          <FoodResultRow
            key={row.product.code}
            food={productFood(row.product, row.product.code, ownerId)}
            onPress={() => pick(row.product)}
          />
        ),
      )}
    </View>
  );
}
