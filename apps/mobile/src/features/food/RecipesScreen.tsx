import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { formatMeasure, t, tf } from '@/lib/i18n';
import type { Recipe } from '@/data/food-reads';
import { useMember } from '@/data/MemberProvider';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppButton, Chip, Header, ListRow, Screen, StatePanel } from '@/ui';
import { PortionSheet } from './PortionSheet';
import { useMealDestination } from './useMealDestination';

/**
 * H-11 Recipes: the member's recipes with per-serving calories. A recipe with an ingredient value that is unknown says
 * so rather than showing a figure as complete. A recipe opens the portion sheet to log it, with editing one tap further; an
 * archived one can only be edited.
 */
export function RecipesScreen() {
  const { data, profile, offline, syncing } = useMember();
  const { category, date, categories, finish } = useMealDestination();
  const [logging, setLogging] = useState<Recipe | null>(null);
  const { theme } = useTheme();
  const router = useRouter();
  const [archived, setArchived] = useState(false);
  const shown = data.recipes.filter((recipe) => recipe.archived === archived);
  const hasArchived = data.recipes.some((recipe) => recipe.archived);
  const edit = (id: string) => router.push({ pathname: '/food-recipe-edit', params: { id } });
  return (
    <Screen>
      <Header title={t('recipesTitle')} back />
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={null}
        timeZone={profile.timezone}
        refreshing={syncing}
      >
        {hasArchived && (
          <View style={{ flexDirection: 'row' }}>
            <Chip
              label={t('recipeShowArchived')}
              selected={archived}
              onPress={() => setArchived((v) => !v)}
            />
          </View>
        )}
        {shown.length === 0 ? (
          <StatePanel
            kind="empty"
            title={t('recipesEmptyTitle')}
            body={t('recipesEmptyBody')}
            icon="restaurant"
            action={{ label: t('recipeNew'), onPress: () => router.push('/food-recipe-edit') }}
          />
        ) : (
          <View style={{ gap: theme.spacing.sm }}>
            {shown.map((recipe) => (
              <ListRow
                key={recipe.id}
                title={recipe.name}
                supporting={[
                  recipe.ingredients.length === 1
                    ? t('recipeIngredientOne')
                    : tf('recipeIngredientCount', { count: recipe.ingredients.length }),
                  recipe.incomplete ? t('recipeIncomplete') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                trailingText={`${formatMeasure(recipe.nutrients.kcal, 'kcal')} · ${t('recipePerServing')}`}
                onPress={() => (recipe.archived ? edit(recipe.id) : setLogging(recipe))}
              />
            ))}
          </View>
        )}
        {shown.length > 0 && (
          <AppButton
            label={t('recipeNew')}
            icon="add"
            onPress={() => router.push('/food-recipe-edit')}
          />
        )}
      </CachedContent>
      {logging && (
        <PortionSheet
          key={logging.id}
          subject={{ kind: 'recipe', recipe: logging }}
          category={category}
          categories={categories}
          date={date}
          favourite={data.favourites.some((f) => f.kind === 'recipe' && f.id === logging.id)}
          onEdit={() => {
            setLogging(null);
            edit(logging.id);
          }}
          onDismiss={() => setLogging(null)}
          onAdded={() => {
            setLogging(null);
            finish();
          }}
        />
      )}
    </Screen>
  );
}
