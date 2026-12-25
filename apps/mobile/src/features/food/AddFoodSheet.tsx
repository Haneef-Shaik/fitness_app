import { useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { View } from 'react-native';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, ListRow, ShapeBadge, Sheet } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { categoryLabel } from './food-categories';
import { MealChips } from './MealChips';

export interface AddFoodSheetProps {
  visible: boolean;
  /** The meal the sheet opens on; the member can change it here. */
  category: string;
  categories: readonly string[];
  date: string;
  onDismiss: () => void;
}

interface Way {
  readonly title: CopyKey;
  readonly hint: CopyKey;
  readonly icon: IconName;
  readonly route: Extract<Href, string>;
}

/** The ways that work for everyone, the most used first. */
const WAYS = [
  { title: 'foodSearch', hint: 'foodChooserSearchHint', icon: 'search', route: '/food-search' },
  {
    title: 'barcodeWayTitle',
    hint: 'barcodeWayHint',
    icon: 'photo_camera',
    route: '/food-barcode',
  },
  { title: 'quickAdd', hint: 'foodChooserQuickHint', icon: 'bolt', route: '/food-quick' },
  {
    title: 'foodChooserRecipes',
    hint: 'foodChooserRecipesHint',
    icon: 'restaurant',
    route: '/food-recipes',
  },
  { title: 'foodChooserNew', hint: 'foodChooserNewHint', icon: 'edit', route: '/food-custom' },
] as const satisfies readonly Way[];

/** The ways that need FitLog Pro. The row says so before the tap. */
const AI_WAYS = [
  {
    title: 'foodAiDescribeWay',
    hint: 'foodAiDescribeHint',
    icon: 'mic',
    route: '/food-ai-describe',
  },
  {
    title: 'foodAiPhotoWay',
    hint: 'foodAiPhotoHint',
    icon: 'psychology',
    route: '/food-ai-photo',
  },
] as const satisfies readonly Way[];

/**
 * H-03: how to add food to a meal on a day. The two AI ways come last, under their own heading, and show their own locked
 * state without a plan (G15 sets who has one). Every other way works without a plan.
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
  // A meal picked here applies to this opening only. The one it opened on stays too, though the usual meal may change
  // meanwhile with the clock or with a sync.
  const [opened, setOpened] = useState({ visible, category });
  if (opened.visible !== visible) {
    setOpened({ visible, category });
    setChosen(null);
  }
  const meal = chosen ?? opened.category;
  const go = (route: (typeof WAYS | typeof AI_WAYS)[number]['route']) => {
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
      <MealChips categories={categories} value={meal} onChange={setChosen} />
      <View style={{ gap: theme.spacing.xs }}>
        {WAYS.map((way) => (
          <ListRow
            key={way.route}
            title={t(way.title)}
            supporting={t(way.hint)}
            leading={
              <ShapeBadge
                icon={way.icon}
                tone={way.route === '/food-search' ? 'accent' : 'tonal'}
              />
            }
            onPress={() => go(way.route)}
          />
        ))}
      </View>
      <AppText variant="titleSmall" accessibilityRole="header">
        {t('foodChooserAi')}
      </AppText>
      <View style={{ gap: theme.spacing.xs }}>
        {AI_WAYS.map((way) => (
          <ListRow
            key={way.route}
            title={t(way.title)}
            supporting={t(way.hint)}
            leading={<ShapeBadge icon={way.icon} tone="coach" />}
            trailingText={t('foodChooserAiPro')}
            onPress={() => go(way.route)}
          />
        ))}
      </View>
    </Sheet>
  );
}
