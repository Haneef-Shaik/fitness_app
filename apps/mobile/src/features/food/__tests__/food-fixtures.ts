import type { Food, NutritionTarget } from '@fitlog/domain';
import type { LoggedMeal } from '@/data/logged-portion';
import type { Recipe } from '@/data/food-reads';

export const OWNER = '00000000-0000-4000-8000-0000000000aa';
export const TODAY = '2026-12-05';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 100;
export const nextId = () => uuid(++counter);

export function meal(
  over: Partial<Omit<LoggedMeal, 'nutrients'>> & {
    nutrients?: Partial<LoggedMeal['nutrients']>;
  } = {},
): LoggedMeal {
  const { nutrients, ...rest } = over;
  return {
    id: nextId(),
    ownerId: OWNER,
    label: 'Dal tadka',
    foodId: null,
    quantity: 1,
    unit: 'serving',
    nutrients: { kcal: 210, protein: 12, carbs: null, fat: null, fibre: null, ...nutrients },
    category: 'lunch',
    consumedAt: '2026-12-05T07:30:00Z',
    localDate: TODAY,
    timezone: 'Asia/Kolkata',
    source: 'member-quick-add:v1',
    confirmed: true,
    estimate: true,
    revision: 1,
    deletedAt: null,
    ...rest,
  };
}

export function food(over: Partial<Food> = {}): Food {
  return {
    id: nextId(),
    version: 1,
    name: 'Paneer, raw',
    aliases: [],
    brand: '',
    referenceQuantity: 100,
    referenceUnit: 'g',
    nutrients: { kcal: 265, protein: 18, carbs: 3, fat: 20, fibre: null },
    servings: [{ name: '1 piece', quantity: 25, unit: 'g' }],
    source: 'catalogue',
    sourceVersion: 'v1',
    ownerId: null,
    archived: false,
    ...over,
  };
}

export function target(over: Partial<NutritionTarget> = {}): NutritionTarget {
  return {
    id: nextId(),
    effectiveDate: '2026-11-01',
    kcal: 2300,
    protein: 140,
    carbs: 260,
    fat: 70,
    fibre: null,
    ...over,
  };
}

export function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: nextId(),
    version: 1,
    name: 'Post-workout shake',
    yieldServings: 1,
    cookedYield: null,
    ingredients: [
      { id: nextId(), foodId: nextId(), foodVersion: 1, name: 'Whey', quantity: 30, unit: 'g' },
    ],
    nutrients: { kcal: 320, protein: 40, carbs: 20, fat: 6, fibre: null },
    incomplete: false,
    notes: '',
    archived: false,
    ...over,
  };
}

/** A member the screens read through useMember(); each test shapes `data` and `offline`. */
export function memberFixture(
  over: {
    data?: Partial<{
      meals: LoggedMeal[];
      foods: Food[];
      targets: NutritionTarget[];
      recipes: Recipe[];
      favourites: { kind: 'food' | 'recipe'; id: string }[];
    }>;
    offline?: boolean;
    drafts?: Record<string, unknown>;
  } = {},
) {
  const data = { meals: [], foods: [], targets: [], recipes: [], favourites: [], ...over.data };
  return {
    profile: { id: OWNER, timezone: 'Asia/Kolkata', displayName: 'Test' },
    data,
    offline: over.offline ?? false,
    syncing: false,
    error: null,
    authPaused: false,
    lastLoadedAt: null,
    drafts: over.drafts ?? {},
    operations: [],
    store: {
      onlineWrite: jest.fn(async (work: () => Promise<void>) => work()),
      onlineDelete: jest.fn(async (work: () => Promise<void>) => work()),
      sync: jest.fn(async () => {}),
      saveDraft: jest.fn(async () => {}),
      getSnapshot: jest.fn(() => ({ data })),
    },
  };
}
