# G14.data review method and counts

"Reviewed" in this goal means two things, and only these two:

1. **A scripted review with recorded rules** that every record passed (`scripts/food/review.mjs`, rule set id
   `g14-scripted-review-v1`, tests in `review.test.mjs`).
2. **A sampled manual read** of 60 USDA and 60 Open Food Facts records, written up in `manual-sample.md`, which refused 2 records.

It does not mean every record was read by a person, and no dietitian or native Hindi reader reviewed anything.

## Which foods are taken

- **USDA** (`scripts/food/usda-rules.mjs`): a food is taken when its description matches an include rule for its dataset
  and no exclude rule. Survey (FNDDS): dishes that name an Indian food (dal, roti/chapatti, paneer, biryani, idli, dosa, samosa,
  naan, paratha, puri, chutney and the like), curries, pulses, plain rice and grains, dairy staples, and plain vegetables and
  fruit in raw or plain-cooked form. SR Legacy and Foundation Foods: pulses, flours and grains, dairy and fats, spices and herbs,
  vegetables, fruit and nuts, meat, fish and eggs, tea, coffee, sugar, honey and molasses of the kinds used in Indian
  cooking. Whole-word matching keeps "roti" from matching "rotisserie". Exclusions: infant and pet food, restaurant
  menu items of other cuisines, salted, frozen, sprouted, enriched, instant, dehydrated and soup or salad forms. The rules are
  the implementer's judgement of "used in Indian cooking"; USDA does not label foods that way, so some taken foods (an apple, a
  fig) are ordinary staples rather than uniquely Indian.
- **Open Food Facts**: sold in India (`countries_tags` lists `en:india`) **and** an Indian GS1 barcode (prefix 890); a liquid
  product (a millilitre pack or a drink category) is refused because the dump states per 100 g even for a drink and gives no
  density, so a litre would be read as a kilogram; a missing name or a malformed barcode is refused. Limit: the liquid test
  reads the pack quantity text and the category tags, so a liquid with neither (an untagged oil with no pack quantity) is not
  caught; its values are per 100 g and no density is stored, so nothing is ever converted from millilitres.

## The scripted rules (every record)

| Rule | Refuses |
|---|---|
| R1 | a name not 2 to 100 characters, without two letters, or containing a link |
| R2 | kcal not stated, or outside 0 to 900 per 100 g (a missing kcal is never made 0) |
| R3 | a stated protein, carbohydrate, fat or fibre outside 0 to 100 g per 100 g |
| R4 | stated protein, carbohydrate and fat adding to more than 100.5 g per 100 g |
| R5 | stated kcal that disagrees with 4P + 4C + 9F by more than 20 kcal and 20 percent (PRD 9.1 energy-mismatch rule), checked only when all four are stated |
| R6 | a household portion without a name or without a positive weight in grams |
| Distinct | two records with the same name and brand (the most complete one is kept) |
| Open Food Facts subset | energy, protein, carbohydrate and fat must all be stated; at most 500 records: first those naming an Indian-cuisine food, then the most completely documented (a pack serving, fibre, a brand), then the most recently edited |

A nutrient the source does not state is stored as `null` and shown as unknown; a value the source states as 0 stays 0. Fibre is
the one nutrient often missing: 24 of the 401 USDA records have a null fibre value; no Open Food Facts record in the subset does
(the subset rule favours records that state it).
A portion is a weight in grams. A serving written in millilitres (even when Open Food Facts fills in a number for it) is dropped,
never read as grams. No density value is stored anywhere.

## Counts (from `review-summary.json`, written by `scripts/food/build.mjs`)

| Step | USDA FDC | Open Food Facts |
|---|---|---|
| Candidates before review | 454 (Survey 99, SR Legacy 303, Foundation 52) | 26,744 sold in India |
| Refused before review | n/a | 5,669 not an Indian barcode; 2,457 liquid; 2,025 no name; 60 bad barcode |
| Candidates entering review | 454 (416 distinct by name) | 16,533 |
| Refused by the scripted rules (a record can break more than one) | R1 1, R2 2, R5 12 | R1 132, R2 8,670 (kcal not stated, or outside 0 to 900), R3 18, R4 58, R5 179 |
| Passed the scripted rules | 401 | 7,613 |
| Then removed for not stating all of kcal, protein, carbs, fat | not applied | 121 |
| Remaining | 401 | 7,492 |
| Duplicates of name and brand dropped | in the 416 above | 498 |
| Distinct reviewed | 401 | 6,994 |
| Left outside the cap of 500 | n/a | 6,494 |
| Removed by the manual read | 0 | 2 |
| **Committed** | **401** | **498** |

**899 distinct reviewed records in total** (distinct by source, name and brand; aliases are not counted). 500 are required.
`node scripts/food/check.mjs` counts them from the committed files and fails below 500.

## Reproducing it

```
node scripts/food/build.mjs --usda-root <dir> --off-jsonl <india.jsonl> --off-meta <meta.json>
node scripts/food/check.mjs
node --test scripts/food/*.test.mjs
```
The same downloads give the same files byte for byte (the sample and the cap are deterministic; a test covers both).
