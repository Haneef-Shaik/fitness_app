// Which USDA FoodData Central foods belong in an India-focused catalogue. This is a recorded, reproducible rule set, not a
// judgement made row by row: a food is taken when its description matches an include rule of its dataset and no exclude rule.
// Each rule has an id that lands in the evidence counts. FNDDS (survey) names Indian dishes outright; SR Legacy and Foundation
// contribute the raw and plain ingredients Indian home cooking is built from. Rules match whole words, so "roti" never matches
// "rotisserie".

const words = (...terms) => new RegExp(`\\b(?:${terms.join('|')})\\b`, 'i');

/** FNDDS dishes and staples (survey_fndds_food). Plain vegetables and fruit are taken only in their raw or plain-cooked form. */
const PLAIN = '(?:, (?:raw|fresh|fresh, cooked, no added fat|cooked, no added fat|cooked))?';
export const SURVEY_RULES = Object.freeze([
  {
    id: 'dish-named-indian',
    pattern: words(
      'dal',
      'dhal',
      'daal',
      'roti',
      'chapp?ati',
      'paneer',
      'biryani',
      'idli',
      'dosa',
      'samosa',
      'naan',
      'paratha',
      'puri',
      'chutney',
      'raita',
      'lassi',
      'kheer',
      'firni',
      'barfi',
      'burfi',
      'halwa',
      'pakora',
      'bhaji',
      'tikka',
      'tandoori',
      'korma',
      'masala',
      'vindaloo',
      'saag',
      'palak',
      'aloo',
      'chole',
      'sambar',
      'upma',
      'poha',
      'khichdi',
      'indian',
    ),
  },
  { id: 'curry', pattern: words('curry') },
  {
    id: 'pulses',
    pattern:
      /^(?:lentils|chickpeas|mung beans?|pigeon peas?|cowpeas?|black-eyed peas?|kidney beans?|split peas?|hummus)\b(?!.*(?:soup|salad|canned, reduced sodium|fat added))/i,
  },
  {
    id: 'rice-and-grain',
    pattern:
      /^(?:rice, (?:white|brown), cooked, no added fat|rice pilaf|rice flour|couscous|millet|oat bran)$/i,
  },
  {
    id: 'dairy-staples',
    pattern:
      /^(?:yogurt, (?:whole milk|low fat milk|nonfat milk), plain|milk, (?:whole|reduced fat|low fat|nonfat)|buttermilk|cheese, (?:cottage|paneer)|ghee, clarified butter)$/i,
  },
  {
    id: 'vegetables',
    pattern: new RegExp(
      `^(?:okra|spinach|cauliflower|eggplant|cabbage|carrots|peas, green|potatoes?|onions|tomatoes|radish|turnips|pumpkin|beets|taro|sweet potato|cucumber|green beans|mustard greens|collards|bitter melon|bell peppers?|bottle gourd|drumstick)${PLAIN}$`,
      'i',
    ),
  },
  {
    id: 'fruits-and-nuts',
    pattern:
      /^(?:mango|banana|coconut|papaya|guava|pomegranate|jackfruit|lychee|tamarind|almonds|cashews|pistachios|peanuts|raisins|dates|figs|apple|orange|watermelon|grapes|pineapple)(?:, (?:raw|fresh))?$/i,
  },
]);

/** SR Legacy and Foundation ingredients (sr_legacy_food, foundation_food). */
export const INGREDIENT_RULES = Object.freeze([
  {
    id: 'pulses',
    pattern: words(
      'lentils?',
      'chickpeas?',
      'mung beans?',
      'mungo beans?',
      'pigeon ?peas?',
      'cowpeas?',
      'kidney beans?',
      'split peas?',
      'moth beans?',
      'hyacinth beans?',
    ),
  },
  {
    id: 'flours-and-grains',
    pattern:
      /^(?:chickpea flour|rice flour|wheat flour|semolina|millet|sorghum|barley, pearled|buckwheat|oat bran|oats|rice, (?:white|brown)|corn flour|cornmeal|bulgur|tapioca|arrowroot|amaranth|wheat, durum)\b/i,
  },
  {
    id: 'dairy-and-fats',
    pattern:
      /^(?:butter, clarified butter|yogurt, plain|milk, (?:whole|reduced fat|lowfat|nonfat|buffalo|goat|dry|canned, evaporated)|buttermilk|cheese, (?:cottage|ricotta)|cream, fluid|oil, (?:mustard|coconut|sesame|peanut|sunflower)|butter, (?:salted|without salt)|egg, whole)/i,
  },
  {
    id: 'spices-and-herbs',
    pattern:
      /^(?:spices, (?:coriander seed|cumin seed|turmeric|fenugreek seed|cardamom|cloves|cinnamon|pepper, black|mustard seed|fennel seed|curry powder|pepper, red or cayenne|chili powder|ginger|garlic powder|nutmeg|saffron|celery seed|poppy seed|bay leaf|paprika|mace|dill seed)|ginger root|garlic, raw|coriander \(cilantro\) leaves|mint|tamarind|spearmint, fresh|fenugreek leaves|curry leaves|poppy seeds|sesame seeds|mustard seed)/i,
  },
  {
    id: 'vegetables',
    pattern:
      /^(?:okra, (?:raw|cooked, boiled, drained, without salt)|spinach, (?:raw|cooked, boiled, drained, without salt)|cauliflower, (?:raw|cooked, boiled, drained, without salt)|eggplant, (?:raw|cooked, boiled, drained, without salt)|balsam-pear|gourd|cabbage, (?:raw|cooked, boiled, drained, without salt)|carrots, (?:raw|cooked, boiled, drained, without salt)|peas, green, (?:raw|cooked, boiled, drained, without salt)|potatoes, (?:white, flesh and skin, raw|boiled, cooked in skin, flesh, without salt)|onions, (?:raw|cooked, boiled, drained, without salt)|tomatoes, red, ripe, raw|radishes, raw|turnips, raw|pumpkin, raw|beets, raw|taro, raw|sweet potato, raw|cucumber, with peel, raw|beans, snap, green, raw|mustard greens, raw|collards, raw|peppers, sweet, green, raw|drumstick leaves, raw|lotus root, raw|yam, raw|cassava, raw|bamboo shoots, raw|jute, potherb, raw|amaranth leaves, raw|fenugreek|curry|lemon juice, raw|lime juice, raw|mushrooms, white, raw)/i,
  },
  {
    id: 'fruits-and-nuts',
    pattern:
      /^(?:mango, raw|mangos, raw|guavas, common, raw|papayas, raw|bananas, raw|pomegranates, raw|jackfruit, raw|coconut meat, raw|coconut milk, raw|litchis, raw|tamarinds, raw|nuts, (?:almonds|cashew nuts, raw|pistachio nuts, raw|walnuts, english|coconut meat, raw)|peanuts, all types, raw|raisins, seedless|dates, medjool|figs, raw|apples, raw, with skin|oranges, raw, all commercial varieties|watermelon, raw|grapes, red or green|pineapple, raw, all varieties|seeds, (?:sesame seeds, whole, dried|sunflower seed kernels, dried|pumpkin and squash seed kernels, dried|flaxseed)|melons, cantaloupe, raw|lemons, raw|limes, raw)/i,
  },
  {
    id: 'meat-fish-eggs',
    pattern:
      /^(?:egg, whole, (?:raw, fresh|cooked, hard-boiled)|game meat, goat, raw|lamb, (?:ground, raw|domestic, leg, whole)|chicken, (?:broilers or fryers, (?:meat only, raw|breast, meat only, raw|drumstick, meat only, raw)|broiler or fryers, breast, skinless, boneless, meat only, raw)|fish, (?:mackerel, atlantic, raw|sardine, atlantic, canned in oil, drained solids with bone|tuna, light, canned in water, drained solids|salmon, atlantic, wild, raw|catfish, channel, wild, raw|tilapia, raw|herring, atlantic, raw|pomfret|shrimp, mixed species, raw)|crustaceans, shrimp)/i,
  },
  {
    id: 'beverages-and-sweets',
    pattern:
      /^(?:tea, (?:black, brewed, prepared with tap water|green, brewed, regular)|coffee, brewed, prepared with tap water|beverages, tea, black, brewed|sugars, (?:granulated|brown)|honey|molasses|beverages, tea)/i,
  },
]);

/** Anything these match is never taken, whatever else matches (the rotisserie trap, infant foods, dog food). */
export const EXCLUDE = Object.freeze(
  /\b(?:rotisserie|baby food|infant formula|babyfood|pet food|dog|restaurant, (?:chinese|italian|latino|mexican|american)|fast foods?|school lunch|usda commodity|alcoholic|with salt|low sodium|reduced sodium|frozen|sprouted|puffed|pre-gelatinized|enriched|bleached|self-rising|instant|dehydrated|dry mix|smart soup|soup|salad|casserole)\b/i,
);

/** The id of the first include rule the description matches for its dataset, or null. */
export function selectionRule(description, dataType) {
  const name = description.trim();
  if (EXCLUDE.test(name)) return null;
  const rules = dataType === 'survey_fndds_food' ? SURVEY_RULES : INGREDIENT_RULES;
  return rules.find((rule) => rule.pattern.test(name))?.id ?? null;
}
