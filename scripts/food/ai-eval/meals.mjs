// The weighed-meal file (AI-2; docs/evidence/AI-2/weighed-meal-protocol.md). The owner types what was weighed; the truth of
// each meal is computed here, so there is no arithmetic by hand. The file is checked strictly: a wrong value here would read
// as a model's error.

export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'];
export const DISH_CLASSES = [
  'bread',
  'rice',
  'dal',
  'sabzi',
  'meat-egg',
  'breakfast',
  'snack',
  'sweet',
  'drink',
  'thali',
];
const MAX_TEXT = 2_000;
const MAX_KCAL_PER_100G = 900;
const PHOTO = /^[\w-][\w. -]*(\/[\w-][\w. -]*)*\.jpe?g$/i;

const fail = (where, problem) => {
  throw new Error(`${where}: ${problem}`);
};

/** An object holding only `keys`, so a mistyped key is never silently ignored. */
function record(value, keys, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(where, 'must be an object');
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown) fail(where, `does not take "${unknown}"`);
  return value;
}
const list = (value, where) =>
  Array.isArray(value) && value.length > 0 ? value : fail(where, 'must be a list with entries');
const grams = (value, where) =>
  Number.isFinite(value) && value > 0 ? value : fail(where, 'must be a number above 0');
const words = (value, where, max = 200) =>
  typeof value === 'string' && value.trim() && value.length <= max
    ? value.trim()
    : fail(where, `must be text of 1 to ${max} characters`);

function per100g(value, where) {
  const fields = record(value, NUTRIENTS, where);
  for (const key of NUTRIENTS) {
    const amount = fields[key];
    const max = key === 'kcal' ? MAX_KCAL_PER_100G : 100;
    if (amount !== null && !(Number.isFinite(amount) && amount >= 0 && amount <= max))
      fail(where, `${key} must be 0 to ${max} per 100 g, or null when the source does not say`);
  }
  if ((fields.protein ?? 0) + (fields.carbs ?? 0) + (fields.fat ?? 0) > 100)
    fail(where, 'protein, carbs and fat add up to more than 100 g per 100 g');
  return fields;
}

function recipe(value, where) {
  const fields = record(value, ['cookedGrams', 'ingredients'], where);
  return {
    cookedGrams: grams(fields.cookedGrams, `${where} cookedGrams`),
    ingredients: list(fields.ingredients, `${where} ingredients`).map((entry, i) => {
      const at = `${where} ingredient ${i + 1}`;
      const item = record(entry, ['name', 'grams', 'source', 'per100g'], at);
      words(item.name, `${at} name`);
      words(item.source, `${at} source`);
      return { grams: grams(item.grams, `${at} grams`), per100g: per100g(item.per100g, at) };
    }),
  };
}

const rounded = (value) => Math.round(value * 10_000) / 10_000;

/** The weighed truth of a meal. A nutrient that any ingredient lacks is unknown for the meal, never zero. */
function weigh(portions) {
  const shares = portions.flatMap(({ recipe: cooked, servedGrams }) =>
    cooked.ingredients.map((item) => ({
      factor: (item.grams / 100) * (servedGrams / cooked.cookedGrams),
      per100g: item.per100g,
    })),
  );
  const total = (key) =>
    shares.some((share) => share.per100g[key] === null)
      ? null
      : rounded(shares.reduce((sum, share) => sum + share.factor * share.per100g[key], 0));
  return Object.fromEntries(NUTRIENTS.map((key) => [key, total(key)]));
}

function meal(value, recipes, where) {
  const fields = record(value, ['id', 'class', 'text', 'photo', 'count', 'portions'], where);
  const id = /^[a-z0-9-]{1,60}$/.test(fields.id)
    ? fields.id
    : fail(where, 'id must be small letters, digits and hyphens');
  const at = `meal "${id}"`;
  if (!DISH_CLASSES.includes(fields.class))
    fail(at, `class must be one of ${DISH_CLASSES.join(', ')}`);
  if (fields.text === undefined && fields.photo === undefined) fail(at, 'needs a text or a photo');
  if (fields.photo !== undefined && !PHOTO.test(fields.photo))
    fail(at, 'photo must be a .jpg file in the folder of the meal file, or below it');
  const portions = list(fields.portions, `${at} portions`).map((entry) => {
    const portion = record(entry, ['recipe', 'servedGrams'], `${at} portion`);
    if (!Object.hasOwn(recipes, portion.recipe)) fail(at, `there is no recipe "${portion.recipe}"`);
    const cooked = recipes[portion.recipe];
    const servedGrams = grams(portion.servedGrams, `${at} servedGrams`);
    if (servedGrams > cooked.cookedGrams) fail(at, 'servedGrams is more than was cooked');
    return { recipe: cooked, servedGrams };
  });
  let count;
  if (fields.count !== undefined) {
    const { unit, quantity } = record(fields.count, ['unit', 'quantity'], `${at} count`);
    if (portions.length > 1) fail(at, 'count is for a meal of one dish');
    count = { unit: words(unit, `${at} count unit`, 20), quantity: grams(quantity, `${at} count`) };
  }
  return {
    id,
    class: fields.class,
    ...(fields.text === undefined ? {} : { text: words(fields.text, `${at} text`, MAX_TEXT) }),
    ...(fields.photo === undefined ? {} : { photo: fields.photo }),
    ...(count ? { count } : {}),
    truth: weigh(portions),
    grams: rounded(portions.reduce((sum, portion) => sum + portion.servedGrams, 0)),
  };
}

export function parseMealSet(json) {
  const fields = record(json, ['fixture', 'recipes', 'meals'], 'meal file');
  if (!fields.recipes || typeof fields.recipes !== 'object') fail('meal file', 'needs recipes');
  const recipes = Object.fromEntries(
    Object.entries(fields.recipes).map(([name, value]) => [
      name,
      recipe(value, `recipe "${name}"`),
    ]),
  );
  const meals = list(fields.meals, 'meal file meals').map((value, i) =>
    meal(value, recipes, `meal ${i + 1}`),
  );
  const ids = meals.map(({ id }) => id);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) fail(`meal "${repeated}"`, 'is in the file twice');
  return { fixture: fields.fixture === true, meals };
}
