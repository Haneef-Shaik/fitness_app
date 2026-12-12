# G14.data acquisition record

Owner decision D9 (12 December 2026): Open Food Facts (ODbL) and USDA FoodData Central (public domain) are the sources; each
stays in its own table; IFCT 2017 is not used; no paid provider. Everything below was retrieved on **12 December 2026** by the
G14.data implementer from the public sites, with no account and no payment. The downloads are not committed (the Open Food Facts
export alone is 1.5 GB); the reviewed subset is, in `content/foods/`.

## USDA FoodData Central (CC0 1.0)

| Dataset (data_type) | Version | File | Bytes-level checksum (sha256 of the zip) |
|---|---|---|---|
| Survey / FNDDS (`survey_fndds_food`) | 2024-10-31 | https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_csv_2024-10-31.zip | `5ccc25ec2777a8982fbb61378a42f415316173eb11e48c9a8ba4cb19f5a4f29c` |
| SR Legacy (`sr_legacy_food`) | 2018-04 | https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip | `b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0` |
| Foundation Foods (`foundation_food` rows only) | 2026-10-29 | https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_csv_2026-10-29.zip | `c3158a5d1b758f56ef20ec76d93603d2bf872e739d51f5f3079e3ef46181351a` |

The versions are the ones on https://fdc.nal.usda.gov/download-datasets on the retrieval date. The Foundation download also holds
about 100,000 lab sub-sample and acquisition rows; only the 498 `foundation_food` rows are foods and only those are read.
In the Survey file `food_nutrient.nutrient_id` holds the nutrient number (208, 203, 204, 205, 291); in the other two it holds
the id (1008, 1003, 1004, 1005, 1079). `scripts/food/values.mjs` handles both and has tests for it.

## Open Food Facts (ODbL 1.0; contents DbCL 1.0)

| Item | Value |
|---|---|
| File | `en.openfoodfacts.org.products.csv.gz`, tab separated, 4,961,472 product rows |
| URL | https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz (redirects to the OFF S3 bucket `openfoodfacts-ds`) |
| Size | 1,566,842,284 bytes (equal to the Content-Length the server sent) |
| sha256 | `020f9174368a81cd90fa8240cc244224e867866bb55e4c2991e8d768512b86ee` |
| Server `Last-Modified` | Sat, 12 Dec 2026 10:18:30 GMT, used as the source version `2026-12-12` |
| Server `ETag` | `"5d5bfc66f7c1cef00c930efb518c396b-299"` |
| Retrieved | 12 Dec 2026, 17:03 UTC |
| Rows sold in India (`countries_tags` lists `en:india`) | 26,744 |

Only the columns listed in `scripts/food/off-extract.mjs` (`OFF_COLUMNS`) were kept: barcode, page URL, last-modified time, name,
pack quantity, brands, category and country tags, serving size and quantity, and the five nutrient columns. No image column,
photo URL or contributor field was read into any working file, and none is in the repository (a test, `off-extract.test.mjs`,
fails if an image, photo or contributor column is added; `check.mjs` refuses an image field in a record).

## How the data was fetched and read

```
curl -L -A "<generic client name>" -o en.openfoodfacts.org.products.csv.gz https://openfoodfacts-ds.s3.eu-west-3.amazonaws.com/en.openfoodfacts.org.products.csv.gz
node scripts/food/off-extract.mjs en.openfoodfacts.org.products.csv.gz india.jsonl      # prints the sha256 and counts above
node scripts/food/build.mjs --usda-root <dir> --off-jsonl india.jsonl --off-meta meta.json   # rewrites content/foods/*.json
node scripts/food/check.mjs                                                                    # the count and metadata test
```

A client name with no personal details was sent to Open Food Facts. No API key, account or login was used for either source.

## What is committed, and why that subset

- `content/foods/usda-fdc.json`: 401 USDA records chosen by recorded rules (`scripts/food/usda-rules.mjs`): the Survey dishes
  and staples that name Indian dishes or pulses, rice and dairy staples, plus SR Legacy and Foundation ingredients used in Indian
  cooking. The rules, their counts and what the review refused are in `review-method.md` and `review-summary.json`.
- `content/foods/open-food-facts.json`: 498 products. All have an Indian (GS1 prefix 890) barcode; solid products only; all of
  energy, protein, carbohydrate and fat stated. 6,994 distinct products passed review; 498 were committed, taken first by
  naming an Indian-cuisine food, then by completeness, then by recency. The cap keeps the repository small and the reviewed set
  readable; the rest are not discarded for being bad, they are just not part of this release.
- `content/foods/aliases.json`: FitLog-authored aliases (not source data).
- `content/foods/search-fixtures.json`: the PRD 9.1 search fixtures.

## Not used

- IFCT 2017: the owner is asking ICMR for permission and, until they reply, it is not used anywhere. The search fixtures pass
  without it (see the handoff).
- Any paid provider, any product photo, and Open Food Facts' API.
