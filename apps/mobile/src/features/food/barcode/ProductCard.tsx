import { View } from 'react-native';
import type { Food } from '@fitlog/domain';
import { formatMeasure, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ShapeBadge } from '@/ui';
import { useAnnouncement } from '@/ui/useAnnouncement';
import { FoodMicronutrients } from '../micronutrients/MicronutrientViews';
import { ExternalLink } from './ExternalLink';

const UNIT = { g: 'unitG', ml: 'foodUnitMl', serving: 'foodUnitServing' } as const;

/** H-17's result: what the barcode is, its two headline figures, where they came from and the way into the portion. */
export function ProductCard({
  food,
  pack,
  mine,
  page,
  onReview,
}: {
  readonly food: Food;
  readonly pack: string | null;
  /** The member's own saved food rather than a fresh lookup. */
  readonly mine: boolean;
  /** The product's page in Open Food Facts, when the values came from there. */
  readonly page: string | null;
  readonly onReview: () => void;
}) {
  const { theme } = useTheme();
  useAnnouncement(food.name);
  const per = tf('foodPer', {
    quantity: food.referenceQuantity,
    unit: t(UNIT[food.referenceUnit]),
  });
  const detail = [food.brand, pack, per].filter(Boolean).join(' · ');
  return (
    <Card tone="high" radius="hero" testID="barcode-product">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <ShapeBadge icon="restaurant" shape="cookie9" tone="accent" />
        <View style={{ flex: 1 }}>
          <AppText variant="titleLarge" accessibilityRole="header">
            {food.name}
          </AppText>
          <AppText tone="muted">{detail}</AppText>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xl }}>
        {(
          [
            ['calories', food.nutrients.kcal, 'kcal'],
            ['protein', food.nutrients.protein, 'g'],
          ] as const
        ).map(([label, value, unit]) => (
          <View key={label}>
            <AppText variant="headline" tone="accent">
              {formatMeasure(value, unit)}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t(label)}
            </AppText>
          </View>
        ))}
      </View>
      {/* A food saved earlier was not looked up now, so nothing can be said about what the database lists. */}
      <FoodMicronutrients micronutrients={food.micronutrients} sayNone={!mine} />
      <AppText variant="caption" tone="muted">
        {mine ? t('barcodeFromMine') : t('barcodeCheckPack')}
      </AppText>
      {page && <ExternalLink label={t('barcodeFromOff')} url={page} />}
      <AppButton label={t('barcodeReview')} icon="add" onPress={onReview} />
    </Card>
  );
}
