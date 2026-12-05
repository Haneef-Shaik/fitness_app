import { z } from 'zod';
import { id, nutrientsSchema } from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';
import type { Database } from './database.types';

// SC-4: the member's own recipes and favourites, read through row-level security (the server writes them by command).
// A recipe's nutrients are per serving; a value an ingredient lacks is null (unknown) and `incomplete` says so.

const ingredientSchema = z.object({
  id,
  foodId: id,
  foodVersion: z.number().int().positive().nullable(),
  name: z.string(),
  quantity: z.number().finite().positive(),
  unit: z.string(),
});
export const recipeSchema = z.object({
  id,
  version: z.number().int().positive(),
  name: z.string().min(1),
  yieldServings: z.number().finite().positive(),
  cookedYield: z
    .object({ quantity: z.number().finite().positive(), unit: z.enum(['g', 'ml']) })
    .nullable(),
  ingredients: z.array(ingredientSchema).min(1),
  nutrients: nutrientsSchema,
  incomplete: z.boolean(),
  notes: z.string(),
  archived: z.boolean(),
});
export type Recipe = z.infer<typeof recipeSchema>;

export const favouriteSchema = z.object({ kind: z.enum(['food', 'recipe']), id });
export type FoodFavourite = z.infer<typeof favouriteSchema>;

type RecipeRow = Database['public']['Tables']['recipes']['Row'];

export function recipeFromRow(
  row: Pick<
    RecipeRow,
    | 'id'
    | 'version'
    | 'name'
    | 'yield_servings'
    | 'cooked_yield'
    | 'ingredients'
    | 'nutrients'
    | 'incomplete'
    | 'notes'
    | 'archived'
  >,
): Recipe {
  return recipeSchema.parse({
    id: row.id,
    version: row.version,
    name: row.name,
    yieldServings: row.yield_servings,
    cookedYield: row.cooked_yield,
    ingredients: row.ingredients,
    nutrients: row.nutrients,
    incomplete: row.incomplete,
    notes: row.notes,
    archived: row.archived,
  });
}

export function favouriteFromRow(row: { kind: string; subject_id: string }): FoodFavourite {
  return favouriteSchema.parse({ kind: row.kind, id: row.subject_id });
}

export async function loadRecipes(): Promise<Recipe[]> {
  const { data, error } = await requireBackend().from('recipes').select('*').order('id');
  if (error) throw error;
  return data.map(recipeFromRow);
}

export async function loadFavourites(): Promise<FoodFavourite[]> {
  const { data, error } = await requireBackend()
    .from('food_favourites')
    .select('kind, subject_id')
    .order('created_at');
  if (error) throw error;
  return data.map(favouriteFromRow);
}
