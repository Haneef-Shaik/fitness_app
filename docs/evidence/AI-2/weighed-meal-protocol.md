# Weighed-meal protocol (AI-2, used by OW-22)

This is how to find out how wrong each AI model is about your food. You weigh real meals, type the weights into one file,
and run one command. The script works out what each meal really contained, asks each model, and writes the errors.

Nothing here has been run against a real model yet. The table in `fixture/report.md` is made of invented meals and
stand-in providers. It only shows that the script works.

## What you need

- A kitchen scale that reads in grams.
- Your phone camera, and this Mac.
- An Anthropic API key (step 5). The run costs money.

## Step 1: choose the meals

- Weigh **at least 50 meals** (PRD 10.3).
- Include **at least 5 meals of a single dish** for each class you eat. The classes are: `bread` (roti, paratha, naan),
  `rice`, `dal`, `sabzi`, `meat-egg`, `breakfast` (idli, dosa, poha, upma), `snack`, `sweet`, `drink`.
- Include **at least 10 mixed plates** and give them the class `thali`.
- A whole meal is compared, not each dish. So the error for `dal` comes only from the dal-only meals.
- Use your normal food. Do not pick dishes because they are easy to weigh.

## Step 2: weigh the cooking (one recipe, many meals)

1. Weigh the empty pot and write it down.
2. Put the bowl on the scale, press **tare** (zero), then add one ingredient and write down its grams. Do this for every
   ingredient, raw, before cooking.
3. Weigh **oil, ghee and butter separately**. They matter more than anything else. If you pour straight from the bottle,
   weigh the bottle before and after: the difference is what you used. Sugar and jaggery the same way. **Oil left in the
   pan was not eaten**: after frying, weigh what is left and subtract it.
4. Cook. Do not weigh the water you add.
5. Weigh the full pot again. Pot with food, minus the empty pot, is `cookedGrams`.
6. For roti: weigh the flour and any ghee, make the rotis, then weigh all the cooked rotis together. That is
   `cookedGrams`.

For a packet food (biscuits, namkeen, curd), the recipe is just the packet's food: one ingredient, and `cookedGrams` is
the same number as its grams.

## Step 3: weigh the plate and photograph it

1. Put the empty plate or katori on the scale and press **tare**.
2. Add one dish and write its grams (`servedGrams`). Press tare again before the next dish.
3. If you ate less than you served, weigh the leftover and subtract it.
4. Take one photo from above with the whole plate in the frame. **No people, faces, hands with rings, letters, screens or
   papers with names** in the picture.

## Step 4: type it in

Keep everything in a folder **outside this repository**, for example `~/fitlog-meals/`. The repository is public; your
meals and photos must never go into it. The script refuses a meal file inside it.

Turn each photo into an upright JPEG no larger than 2048 pixels, in two commands (checked on macOS 27.2 with test
pictures, not yet with a real iPhone photo, so look at your first one):

```bash
mkdir -p ~/fitlog-meals/photos ~/fitlog-meals/upright
qlmanage -t -s 2048 -o ~/fitlog-meals/upright IMG_0001.HEIC
sips -s format jpeg -s formatOptions 85 ~/fitlog-meals/upright/IMG_0001.HEIC.png --out ~/fitlog-meals/photos/meal-01.jpg
```

The first command turns the picture the right way up. Do not convert with `sips` alone: it leaves some photos lying on
their side with only a note saying how to turn them. The script refuses a photo that carries that note.

Before anything is sent, the script also removes location and camera data from the picture in memory. Your own files are
not changed.

Save this as `~/fitlog-meals/meals.json` and add your meals:

```json
{
  "recipes": {
    "toor-dal-12-jan": {
      "cookedGrams": 500,
      "ingredients": [
        {
          "name": "toor dal, raw",
          "grams": 80,
          "source": "packet label",
          "per100g": { "kcal": 343, "protein": 22, "carbs": 63, "fat": 1.5, "fibre": 15 }
        },
        {
          "name": "ghee",
          "grams": 5,
          "source": "packet label",
          "per100g": { "kcal": 900, "protein": 0, "carbs": 0, "fat": 100, "fibre": 0 }
        }
      ]
    },
    "roti-12-jan": {
      "cookedGrams": 150,
      "ingredients": [
        {
          "name": "whole wheat atta",
          "grams": 100,
          "source": "packet label",
          "per100g": { "kcal": 340, "protein": 12, "carbs": 70, "fat": 2, "fibre": 11 }
        }
      ]
    }
  },
  "meals": [
    {
      "id": "meal-01",
      "class": "dal",
      "text": "1 katori toor dal",
      "photo": "photos/meal-01.jpg",
      "portions": [{ "recipe": "toor-dal-12-jan", "servedGrams": 150 }]
    },
    {
      "id": "meal-02",
      "class": "thali",
      "text": "2 roti aur 1 katori dal",
      "portions": [
        { "recipe": "roti-12-jan", "servedGrams": 75 },
        { "recipe": "toor-dal-12-jan", "servedGrams": 150 }
      ]
    }
  ]
}
```

You do no sums. For `meal-01` the script works out 95.82 kcal from the weights above.

Rules for the file:

- The numbers above are only examples. Use the values from your own source.
- `per100g` is **per 100 grams**, for the food in the state you weighed it: raw values for a raw weight.
- Good sources are the packet label, the Indian Food Composition Tables (IFCT 2017, National Institute of Nutrition) and
  USDA FoodData Central. Write which one in `source`.
- **Check the energy unit.** If your source's energy column says kJ (kilojoules), divide by 4.184 to get `kcal`.
- **`carbs` includes fibre**, as in USDA FoodData Central. If your source lists carbohydrate as "available" or without
  fibre, add the fibre to it. Check this for IFCT and for packet labels before you copy a number.
- If the source does not give a value (often `fibre`), write `null`. **Never write 0 for "not known".**
- `text` is what you would really type into the app: "1 katori dal", "2 roti aur sabzi". Do not put the weighed grams in
  it, or the test is too easy. Hindi and Hinglish are fine.
- Give each meal both `text` and `photo` where you can. They are scored separately.
- For a counted food in a single-dish meal you can add `"count": { "unit": "piece", "quantity": 2 }`. The script then
  checks the portion the model says ("2 pieces") as well as grams.

## Step 5: run it

1. In the Anthropic console, make an API key in a workspace with a **low spend limit**. That is your second guard.
2. Understand what is sent: the meal text and the cleaned photo, with the app's own food prompt. `claude-opus-5-6`
   requires the provider to keep requests for 30 days (`../AI-1/model-check.md`). Send only your own food.
3. Type the key without it appearing on screen or in your shell history, then run:

```bash
read -rs AI_PROVIDER_API_KEY && export AI_PROVIDER_API_KEY
node scripts/food/ai-eval.mjs --real --meals ~/fitlog-meals/meals.json --cap-usd 5
```

This compares `claude-opus-5-6`, `claude-sonnet-5-6` and `claude-haiku-5-5`. To compare only some, add
`--models claude-sonnet-5-6,claude-haiku-5-5`.

**The cap.** The script sets aside the most a call could cost before making it ($0.16 for opus, $0.08 for sonnet, $0.004
for haiku), then records what it really cost. It stops before a call that could pass `--cap-usd`. The cap counts
everything ever spent on this `answers.json`, including calls that failed and may still have been billed. If it stops,
raise the cap and run the same command again. Deleting `answers.json` also forgets what was spent.

It also stops after six calls in a row fail, so a provider outage cannot use up the cap. Only one run can use a meal
folder at a time. If a run was killed and the next one says another run is using the file, delete
`answers.json.lock`.

## Step 6: read the result

- `docs/evidence/AI-2/measured/report.md` has the errors per nutrient, per dish class, per model, for text and for photo,
  and the measured cost and time. It holds no meal text or photo, so it can be committed.
- **To compare models, read only the tables under "Models side by side"**, for the nutrients and for portion error. They
  count the same meals for every model, and show how many. A `-` with 0 meals means they cannot be compared there. The
  tables further down score each model on its own answers: a model that answers hard meals in "katori", or not at all,
  can look better there when it is not.
- `answers.json` and `review.txt` appear beside your meal file. Keep them there.
- If the report says **INCOMPLETE**, run the same command again. Only the missing answers are asked (and paid for).
- If you fix a weight or a nutrient value, run it again: the answers are re-scored free. If you change a meal's text or
  photo, that one is asked again.

## Step 7: count the corrections

The script cannot know whether you would have accepted an answer. Open `review.txt`. For each answer write yes or no
**after the colon**: would you have had to change a food, a portion or a number before saving it? A re-run keeps what you
wrote while that answer is unchanged. For each model, divide the yes answers by all its answers. That is the **human
correction rate**. Also count the meals in the report's "failed" column.

## Step 8: decide (OW-22)

Write in the tracker decision log: the model you choose, its error from the "Models side by side" tables (with the meal
counts), its correction rate, the number of failed meals, its measured cost per call and the monthly spend cap. What error is acceptable is your release decision (DEC-08). If you choose a
model other than `claude-opus-5-6`, the pin in `supabase/functions/_shared/ai/models.ts` is changed in a reviewed commit.
