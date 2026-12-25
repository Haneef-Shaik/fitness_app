import { View } from 'react-native';
import { formatMeasure, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, ListRow } from '@/ui';
import { isFromOff } from './barcode/saved-food';
import { subjectId, type Subject } from './food-search';
import { FoodResultRow } from './FoodResultRow';
import { OffCredit } from './OffCredit';

/** One list of foods and recipes, with its heading and, when a food in it came from Open Food Facts, one credit. */
export function SearchResults({
  title,
  subjects,
  onPick,
}: {
  readonly title?: string;
  readonly subjects: readonly Subject[];
  readonly onPick: (subject: Subject) => void;
}) {
  const { theme } = useTheme();
  if (!subjects.length) return null;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      {!!title && (
        <AppText variant="titleSmall" accessibilityRole="header">
          {title}
        </AppText>
      )}
      {subjects.map((subject) =>
        subject.kind === 'recipe' ? (
          <ListRow
            key={`recipe:${subjectId(subject)}`}
            title={subject.recipe.name}
            supporting={[
              t('foodScopeRecipe'),
              t('recipePerServing'),
              ...(subject.recipe.incomplete ? [t('recipeIncomplete')] : []),
            ].join(' · ')}
            trailingText={formatMeasure(subject.recipe.nutrients.kcal, 'kcal')}
            onPress={() => onPick(subject)}
          />
        ) : (
          <FoodResultRow
            key={`food:${subjectId(subject)}`}
            food={subject.food}
            onPress={() => onPick(subject)}
          />
        ),
      )}
      {subjects.some((subject) => subject.kind === 'food' && isFromOff(subject.food)) && (
        <OffCredit />
      )}
    </View>
  );
}
