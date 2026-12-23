import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Chip, ListRow, Sheet } from '@/ui';
import { categoryLabel } from './food-categories';

export interface AddFoodSheetProps {
  visible: boolean;
  /** The meal the sheet opens on; the member can change it here. */
  category: string;
  categories: readonly string[];
  date: string;
  onDismiss: () => void;
}

const WAYS = [
  { key: 'search', title: 'foodSearch', hint: 'foodChooserSearchHint', route: '/food-search' },
  { key: 'barcode', title: 'barcodeWayTitle', hint: 'barcodeWayHint', route: '/food-barcode' },
  { key: 'quick', title: 'quickAdd', hint: 'foodChooserQuickHint', route: '/food-quick' },
  {
    key: 'recipes',
    title: 'foodChooserRecipes',
    hint: 'foodChooserRecipesHint',
    route: '/food-recipes',
  },
  { key: 'new', title: 'foodChooserNew', hint: 'foodChooserNewHint', route: '/food-custom' },
] as const;

/**
 * H-03: how to add food to a meal on a day. The AI ways in (photo, describe) belong to AI-3 and the Pro state to G15,
 * so they are not here; barcode scanning is AP-7 (H-17). Every way here works without a plan.
 */
export function AddFoodSheet({
  visible,
  category,
  categories,
  date,
  onDismiss,
}: AddFoodSheetProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  // A meal picked here applies to this opening only: closing the sheet or opening it from another meal starts afresh.
  const [seen, setSeen] = useState({ visible, category });
  if (seen.visible !== visible || seen.category !== category) {
    setSeen({ visible, category });
    setChosen(null);
  }
  const meal = chosen && categories.includes(chosen) ? chosen : category;
  const go = (route: (typeof WAYS)[number]['route']) => {
    onDismiss();
    router.push({ pathname: route, params: { category: meal, date } });
  };
  return (
    <Sheet
      visible={visible}
      title={tf('foodAddTo', { category: categoryLabel(meal) })}
      closeLabel={t('close')}
      onDismiss={onDismiss}
      testID="add-food-sheet"
    >
      <AppText variant="label" tone="muted">
        {t('foodChooseCategory')}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {categories.map((name) => (
          <Chip
            key={name}
            label={categoryLabel(name)}
            selected={name === meal}
            onPress={() => setChosen(name)}
          />
        ))}
      </View>
      {WAYS.map((way) => (
        <ListRow
          key={way.key}
          title={t(way.title)}
          supporting={t(way.hint)}
          onPress={() => go(way.route)}
        />
      ))}
    </Sheet>
  );
}
