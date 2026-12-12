# G14.data manual sample read

Method. After the scripted review (see `review-method.md`), the implementer (an AI model, not a nutritionist or a native Hindi
reader) read a reproducible sample of the committed records: 60 USDA and 58 Open Food Facts records (60 of each were
drawn by salted hash, `g14-manual-sample-v1`; two Open Food Facts records were refused and removed, see below). For each record the
check was: is it a real food a member would log; do the five values look plausible for it (kcal / protein / carbs / fat / fibre,
per 100 g, null = not stated); is each household portion a weight in grams the source states; do its aliases mean the same food.

Read on 12 December 2026. Sampled records carry `reviewSampled: true` in `content/foods/*.json` and in the database
(`review_sampled`).

## What the read found

- Two Open Food Facts records were refused: 8901030900334 (Knorr Chicken Delite) and 8901058025408 (Maggie Masala). Their per 100 g
  values sit beside serving sizes that suggest the figures are "as prepared" rather than "as sold", which the dump does not
  state. They are listed with reasons in `content/foods/manual-exclusions.json` and dropped by `scripts/food/build.mjs`.
  That is 2 of 60 sampled (3%). It is a measure of how often crowd-sourced records are unclear about their basis; the same
  doubt may apply to some un-sampled Open Food Facts records. The scripted rules cannot see it.
- The alias term list matches words without context. Examples seen: "Rice flour" also reads "chawal" (fine), a bitter gourd
  matched the bottle gourd word (term fixed during the read), and a few records such as a flavoured nut milk or a candy with rice
  cereal would carry the rice or milk alias (the selection rules were tightened so the candy is gone; the nut-milk style of case
  remains possible). Aliases never change a nutrient and a wrong alias only adds a search hit that ranks below an exact name.
- USDA portions are used as the source states them, including odd ones such as "1 pea = 2 g" and "Guideline amount in salad = 50 g".
- Foundation Foods values had long decimal tails; all values are rounded to two decimals (nothing else is changed).
- No record was found with a nutrient of 0 where the source gave none: the extractor never writes 0 for a blank (tests in
  `scripts/food/values.test.mjs`), and the committed files hold 24 USDA records with a null fibre value and no null kcal.

## What was not reviewed

- Records outside the sample were checked by the scripted rules only.
- No qualified reviewer (dietitian or native Hindi reader) read anything. The Hindi and Hinglish aliases are the
  implementer's, checked against the search fixtures and this sample. They are G14.hi's and OW-13's to review.
- Open Food Facts values are crowd-sourced and unaudited by FitLog against the physical packs.

## The sample

| Source | Record id | Name | kcal / protein / carbs / fat / fibre per 100 g | Verdict |
|---|---|---|---|---|
| USDA FDC (sr) | 167716 | Cheese, cottage, lowfat, 1% milkfat, with vegetables | 67 / 10.9 / 3 / 1 / 0 | read, no problem |
| USDA FDC (sr) | 167786 | Tamarind nectar, canned | 57 / 0.09 / 14.73 / 0.12 / 0.5 | read, no problem |
| USDA FDC (sr) | 168156 | Lime juice, raw | 25 / 0.42 / 8.42 / 0.07 / 0.4 | read, no problem |
| USDA FDC (sr) | 168391 | Balsam-pear (bitter gourd), leafy tips, raw | 30 / 5.3 / 3.29 / 0.69 / null | read, no problem |
| USDA FDC (sr) | 168463 | Spinach, cooked, boiled, drained, without salt | 23 / 2.97 / 3.75 / 0.26 / 2.4 | read, no problem |
| USDA FDC (sr) | 168929 | Cornmeal, degermed, unenriched, yellow | 370 / 7.11 / 79.45 / 1.75 / 3.9 | read, no problem |
| USDA FDC (sr) | 169210 | Bamboo shoots, raw | 27 / 2.6 / 5.2 / 0.3 / 2.2 | read, no problem |
| USDA FDC (sr) | 169220 | Cowpeas (blackeyes), immature seeds, raw | 90 / 2.95 / 18.83 / 0.35 / 5 | read, no problem |
| USDA FDC (sr) | 169230 | Garlic, raw | 149 / 6.36 / 33.06 / 0.5 / 2.1 | read, no problem |
| USDA FDC (sr) | 169251 | Mushrooms, white, raw | 22 / 3.09 / 3.26 / 0.34 / 1 | read, no problem |
| USDA FDC (sr) | 169714 | Rice flour, white, unenriched | 366 / 5.95 / 80.13 / 1.42 / 2.4 | read, no problem |
| USDA FDC (sr) | 169759 | Rice, white, long-grain, parboiled, unenriched, cooked | 123 / 2.91 / 26.05 / 0.37 / 0.9 | read, no problem |
| USDA FDC (sr) | 169997 | Coriander (cilantro) leaves, raw | 23 / 2.13 / 3.67 / 0.52 / 2.8 | read, no problem |
| USDA FDC (sr) | 170071 | Yam, raw | 118 / 1.53 / 27.88 / 0.17 / 4.1 | read, no problem |
| USDA FDC (sr) | 170159 | Nuts, almonds, oil roasted, without salt added | 607 / 21.23 / 17.68 / 55.17 / 10.5 | read, no problem |
| USDA FDC (sr) | 170286 | Buckwheat | 343 / 13.25 / 71.5 / 3.4 / 10 | read, no problem |
| USDA FDC (sr) | 170397 | Cauliflower, cooked, boiled, drained, without salt | 23 / 1.84 / 4.11 / 0.45 / 2.3 | read, no problem |
| USDA FDC (sr) | 170684 | Arrowroot flour | 357 / 0.3 / 88.15 / 0.1 / 3.4 | read, no problem |
| USDA FDC (sr) | 170858 | Cream, fluid, light whipping | 292 / 2.17 / 2.96 / 30.91 / 0 | read, no problem |
| USDA FDC (sr) | 170886 | Yogurt, plain, low fat | 63 / 5.25 / 7.04 / 1.55 / 0 | read, no problem |
| USDA FDC (sr) | 171278 | Milk, goat, fluid, with added vitamin D | 69 / 3.56 / 4.45 / 4.14 / 0 | read, no problem |
| USDA FDC (sr) | 171284 | Yogurt, plain, whole milk | 61 / 3.47 / 4.66 / 3.25 / 0 | read, no problem |
| USDA FDC (sr) | 171883 | Beverages, tea, green, ready to drink, ginseng and honey, sweetened | 30 / 0 / 7.16 / 0.18 / 0 | read, no problem |
| USDA FDC (sr) | 172193 | Milk, reduced fat, fluid, 2% milkfat, with added nonfat milk solids, without added vitamin A | 56 / 3.95 / 5.49 / 1.98 / 0 | read, no problem |
| USDA FDC (sr) | 172205 | Milk, reduced fat, fluid, 2% milkfat, without added vitamin A and vitamin D | 50 / 3.3 / 4.8 / 1.98 / 0 | read, no problem |
| USDA FDC (sr) | 172231 | Spices, turmeric, ground | 312 / 9.68 / 67.14 / 3.25 / 22.7 | read, no problem |
| USDA FDC (sr) | 172328 | Oil, sunflower, linoleic, (partially hydrogenated) | 884 / 0 / 0 / 100 / 0 | read, no problem |
| USDA FDC (sr) | 173021 | Figs, raw | 74 / 0.75 / 19.18 / 0.3 / 2.9 | read, no problem |
| USDA FDC (sr) | 173232 | Beverages, tea, herb, other than chamomile, brewed | 1 / 0 / 0.2 / 0 / 0 | read, no problem |
| USDA FDC (sr) | 175176 | Fish, tilapia, raw | 96 / 20.08 / 0 / 1.7 / 0 | read, no problem |
| USDA FDC (sr) | 175179 | Crustaceans, shrimp, raw | 85 / 20.1 / 0 / 0.51 / null | read, no problem |
| USDA FDC (sr) | 175180 | Crustaceans, shrimp, cooked | 99 / 23.98 / 0.2 / 0.28 / null | read, no problem |
| USDA FDC (sr) | 175209 | Cowpeas, catjang, mature seeds, cooked, boiled, without salt | 117 / 8.13 / 20.32 / 0.71 / 3.6 | read, no problem |
| USDA FDC (sr) | 175303 | Game meat, goat, raw | 109 / 20.6 / 0 / 2.31 / 0 | read, no problem |
| USDA FDC (foundation) | 2346394 | Nuts, walnuts, English, halves, raw | 678.66 / 14.56 / 10.91 / 69.74 / 5.21 | read, no problem |
| USDA FDC (survey) | 2706438 | Chicken curry with rice | 116 / 4.96 / 15.12 / 4 / 1 | read, no problem |
| USDA FDC (survey) | 2707383 | Kidney beans, from canned, no added fat | 135 / 8.7 / 24.72 / 0.6 / 8 | read, no problem |
| USDA FDC (survey) | 2707414 | Chickpeas, NFS | 211 / 8.23 / 25.48 / 8.91 / 7.1 | read, no problem |
| USDA FDC (survey) | 2707418 | Chickpeas, from canned, no added fat | 146 / 8.19 / 22.45 / 3.24 / 7.3 | read, no problem |
| USDA FDC (survey) | 2707425 | Lentils, from dried, no added fat | 115 / 8.97 / 20.01 / 0.38 / 7.9 | read, no problem |
| USDA FDC (survey) | 2707427 | Dal | 145 / 8.6 / 19.17 / 4.31 / 7.5 | read, no problem |
| USDA FDC (survey) | 2707432 | Lentil curry with rice | 118 / 3.28 / 18.6 / 3.5 / 2.2 | read, no problem |
| USDA FDC (survey) | 2708377 | Millet | 118 / 3.5 / 23.57 / 1 / 1.3 | read, no problem |
| USDA FDC (survey) | 2708414 | Rice, brown, cooked, no added fat | 123 / 2.43 / 25.76 / 1.11 / 1 | read, no problem |
| USDA FDC (survey) | 2708993 | Kidney beans and white rice | 158 / 5.9 / 23.91 / 4.29 / 4.3 | read, no problem |
| USDA FDC (survey) | 2709238 | Guava, raw | 68 / 2.55 / 14.32 / 0.95 / 5.4 | read, no problem |
| USDA FDC (survey) | 2709246 | Papaya, raw | 43 / 0.47 / 10.82 / 0.26 / 1.7 | read, no problem |
| USDA FDC (survey) | 2709567 | Taro, cooked | 141 / 1.57 / 27.55 / 2.95 / 4.3 | read, no problem |
| USDA FDC (survey) | 2709614 | Spinach, raw | 27 / 2.85 / 2.41 / 0.62 / 1.6 | read, no problem |
| USDA FDC (survey) | 2709615 | Spinach, fresh, cooked, no added fat | 33 / 3.41 / 3.1 / 0.7 / 1.9 | read, no problem |
| USDA FDC (survey) | 2709660 | Carrots, raw | 44 / 0.87 / 9.68 / 0.24 / 2.9 | read, no problem |
| USDA FDC (survey) | 2709852 | Green beans, fresh, cooked, no added fat | 42 / 2.05 / 7.7 / 0.29 / 3.1 | read, no problem |
| USDA FDC (survey) | 2709929 | Eggplant, cooked, no added fat | 27 / 1.05 / 6.3 / 0.19 / 3.2 | read, no problem |
| USDA FDC (survey) | 2709950 | Onions, cooked, no added fat | 47 / 1.29 / 10.96 / 0.12 / 2 | read, no problem |
| USDA FDC (survey) | 2710066 | Pakora | 125 / 4.92 / 16.24 / 4.77 / 3.2 | read, no problem |
| USDA FDC (survey) | 2710168 | Ghee, clarified butter | 876 / 0.28 / 0 / 99.48 / 0 | read, no problem |
| USDA FDC (survey) | 2710178 | Curry sauce | 95 / 1.39 / 5.03 / 8.22 / 1.4 | read, no problem |
| USDA FDC (foundation) | 2710835 | Corn flour, masa harina, white or yellow, dry, raw | 366.03 / 7.56 / 76.69 / 4.34 / 7.04 | read, no problem |
| USDA FDC (foundation) | 2710840 | Sorghum flour, white, pearled, unenriched, dry, raw | 349.56 / 10.21 / 73.51 / 3.24 / 3.3 | read, no problem |
| USDA FDC (foundation) | 2710842 | Sorghum, whole grain, white, dry, raw | 340.99 / 10.08 / 73.57 / 4.22 / 8.27 | read, no problem |
| Open Food Facts | 8901042956763 | Lemon Rice (MTR) | 226 / 2.96 / 31.2 / 10 / 0 | read, no problem |
| Open Food Facts | 8901058845617 | Chilly Chow Cuppa Noodles (Maggi) | 428.57 / 8.57 / 57.14 / 18.57 / 2.7 | read, no problem |
| Open Food Facts | 8901063032323 | Treat Cream Wafers (Britannia) | 513 / 6.3 / 67.5 / 24.2 / 0 | read, no problem |
| Open Food Facts | 8901595862962 | Schezwan Chutney (Ching's Secret) | 177 / 0 / 20 / 10 / 6.67 | read, no problem |
| Open Food Facts | 8901595971701 | Lemon Coriander Instant Soup (Ching's Secret) | 313.33 / 2.53 / 74.67 / 0.67 / 6 | read, no problem |
| Open Food Facts | 8901648001041 | Ultimate Brown Bread (Mother Dairy) | 224 / 8 / 43 / 1.3 / 4.1 | read, no problem |
| Open Food Facts | 8904043904627 | Tata Sampann California Almonds (Tata Sampann) | 596 / 20.6 / 29.9 / 43.8 / 12.5 | read, no problem |
| Open Food Facts | 8904083519140 | Organic Whole Wheat Flour (24 Mantra Organic) | 333.33 / 10 / 73.33 / 1.67 / 13.33 | read, no problem |
| Open Food Facts | 8904246910111 | Priya Cut Mango Pickle Without Garlic (priya) | 245 / 3.01 / 14.79 / 19.31 / 2.67 | read, no problem |
| Open Food Facts | 8905507002309 | Zahidi Dates (First Crop) | 314 / 2.5 / 75 / 0.4 / 8 | read, no problem |
| Open Food Facts | 8906000920039 | Daadis Methi Khakhra (Daadi's) | 472.75 / 10.55 / 65.15 / 18.9 / 7.4 | read, no problem |
| Open Food Facts | 8906000920558 | Besan Ghee Laddoo (Daadi's) | 479 / 6.94 / 74.84 / 16.88 / 3 | read, no problem |
| Open Food Facts | 8906008811216 | Fortune Rawa Semolina (Fortune) | 364.3 / 10.31 / 75.3 / 1.3 / 4 | read, no problem |
| Open Food Facts | 8906008813845 | Long Grain Rice (Charminar) | 345 / 6.5 / 79 / 0.5 / 1.07 | read, no problem |
| Open Food Facts | 8906009182100 | California Pistachios Roasted & Salted (HansRaj Superia) | 568 / 21 / 27 / 46 / 10 | read, no problem |
| Open Food Facts | 8906009533131 | RiteBite Max Protein 7 Grain Breakfast Cookie Nuts & Seeds (RiteBite) | 485.45 / 18.18 / 42.73 / 26.55 / 7.27 | read, no problem |
| Open Food Facts | 8906010090715 | Cream Cheese (D'Lecta) | 339.81 / 6.9 / 5.04 / 32.45 / 0 | read, no problem |
| Open Food Facts | 8906021910200 | dates (royal crown) | 353.2 / 2.1 / 86.2 / 0 / 9 | read, no problem |
| Open Food Facts | 8906021927079 | apis seeded dates (apis) | 365 / 1.79 / 88.75 / 0 / 7.07 | read, no problem |
| Open Food Facts | 8906033531394 | Snapin Chilli Flakes (Snapin) | 394.4 / 17.7 / 60.6 / 9 / 9.07 | read, no problem |
| Open Food Facts | 8906035140143 | Banana Chips (Chipo) | 530 / 2.6 / 61.3 / 30.4 / 6.2 | read, no problem |
| Open Food Facts | 8906036670830 | butter (nandini) | 750 / 0.75 / 1.1 / 82.5 / 0 | read, no problem |
| Open Food Facts | 8906078269900 | Pav Bread (English Oven) | 276.43 / 9.05 / 51.06 / 2.09 / 8.59 | read, no problem |
| Open Food Facts | 8906081944856 | Meishi Gochujang Chilli Sauce (Meishi) | 128 / 2 / 27.1 / 1.3 / 0.66 | read, no problem |
| Open Food Facts | 8906082577466 | Cornitos Crusties Italian Cheese Potato Puffs (Cornitos) | 129 / 2 / 19 / 5 / 1 | read, no problem |
| Open Food Facts | 8906090576970 | Banana Chips (Too Yumm) | 491.67 / 2.5 / 66.67 / 22.5 / 5 | read, no problem |
| Open Food Facts | 8906097592911 | goodeatz Lentil Soup (Fast&Up) | 354.2 / 51.1 / 26.7 / 2.8 / 8.9 | read, no problem |
| Open Food Facts | 8906107173758 | Chicken Salami (Prasuma) | 164 / 14.8 / 1.1 / 11.6 / 0 | read, no problem |
| Open Food Facts | 8906112995857 | Whole Wheat Bread (LO Foods) | 246 / 13.1 / 49.5 / 1 / 6.6 | read, no problem |
| Open Food Facts | 8906115983097 | Moong Dal (Himalayan Natives) | 345 / 24 / 61 / 2.23 / 19 | read, no problem |
| Open Food Facts | 8906117362302 | Country Delight Instant Oats (Country Delight) | 400 / 12 / 67 / 9.8 / 10 | read, no problem |
| Open Food Facts | 8906120101721 | Farmley Premium Raisins (Farmley) | 299 / 3.1 / 79.2 / 0.5 / 3.7 | read, no problem |
| Open Food Facts | 8906127550836 | Chocolate Peanut Butter Crunch (Alpino) | 591 / 26 / 16 / 47 / 7 | read, no problem |
| Open Food Facts | 8906127551703 | Oats - Classic Coffee (Alpino) | 394 / 24 / 43 / 14 / 11 | read, no problem |
| Open Food Facts | 8906131682189 | Mille Jowar Puff (Mille) | 438.3 / 6.7 / 61.4 / 18.6 / 3.8 | read, no problem |
| Open Food Facts | 8906131683063 | Wheat, Apple & Date With Milk Cereal (Slurrp Farm) | 384.4 / 13.3 / 65.6 / 8.5 / 5.2 | read, no problem |
| Open Food Facts | 8906133310592 | Almond Bon Bon (Karachi's) | 528 / 4.52 / 64.55 / 28.03 / 4.73 | read, no problem |
| Open Food Facts | 8906135091048 | apis Corn Flakes (apis) | 388 / 6.8 / 88.4 / 0.79 / 2.86 | read, no problem |
| Open Food Facts | 8906136650275 | Pintola peanut butter unsweetened (Pintola) | 610 / 37 / 16.3 / 43 / 8 | read, no problem |
| Open Food Facts | 8906136650657 | Pintola Rice Crackers (Organic) | 384 / 9 / 78 / 3.5 / 6.5 | read, no problem |
| Open Food Facts | 8906136651456 | Jumbo Rolled Oats (Pintola) | 382 / 13.9 / 72 / 5.3 / 11.6 | read, no problem |
| Open Food Facts | 8906142778024 | Bolas cashew nuts (BOLAS) | 570 / 18.27 / 30.19 / 43.85 / 3.3 | read, no problem |
| Open Food Facts | 8906143891647 | Cold Coffee Whey Protein Isolate + Concentrate (The Whole Truth) | 383.14 / 71.14 / 18 / 3.14 / 4.57 | read, no problem |
| Open Food Facts | 8906160781365 | Black Truffle Brown Rice Crisps (Asmita) | 484.1 / 8.66 / 65.47 / 20.84 / 18.32 | read, no problem |
| Open Food Facts | 8906161540176 | Cookie Crunch Delight (Stroom) | 406.68 / 32.08 / 39.86 / 15.75 / 6.4 | read, no problem |
| Open Food Facts | 8906162361220 | Chickpea & Pumpkin Hummus (SimplifyFoods) | 110 / 1 / 20 / 3 / 0 | read, no problem |
| Open Food Facts | 8906163832415 | Farmley Omani Dates Fard (Farmley) | 331 / 2.8 / 80 / 0.4 / 7 | read, no problem |
| Open Food Facts | 8906183982091 | Peanut butter chocolate crunchy (Beast life) | 553.5 / 24.5 / 16 / 43.5 / 6.5 | read, no problem |
| Open Food Facts | 8906195000011 | Cooked Kabuli Chana (FreshCon) | 130 / 7.2 / 22 / 1.5 / 6.9 | read, no problem |
| Open Food Facts | 8906199680615 | Whey Protein Isolate Coffee (The Func. Lab) | 371.43 / 85.71 / 6 / 1.14 / 1.5 | read, no problem |
| Open Food Facts | 8908000589599 | Onion rings (SNAK UP) | 485.04 / 7.34 / 63.25 / 22.52 / 0.66 | read, no problem |
| Open Food Facts | 8908009059321 | Zero Maida Multi Grain Bread (The Health Factory) | 240.91 / 13.12 / 43.62 / 1.55 / 6.9 | read, no problem |
| Open Food Facts | 8908010900087 | Pintola organic peanut butter (Pintola) | 639 / 30 / 18 / 49 / 9 | read, no problem |
| Open Food Facts | 8908012731054 | Jaggery Powder (Dr Brand) | 375 / 0 / 89.4 / 0 / 0 | read, no problem |
| Open Food Facts | 8908012945055 | 100% Moong and Edmame spaghetti (pink harvest farms) | 185 / 21.2 / 18 / 2.95 / 10 | read, no problem |
| Open Food Facts | 8908013479115 | The whole truth coffee cocoa protein bar (The whole Truth) | 471.9 / 27.5 / 37.3 / 23.7 / 8.5 | read, no problem |
| Open Food Facts | 8908023145062 | Kerala Banana Chips (Beyond Snack) | 510.88 / 5.36 / 67.17 / 25.51 / 6.02 | read, no problem |
| Open Food Facts | 8908024977235 | Sour Cream & Onion Multigrain Chips (SUPERYOU) | 410 / 25 / 62.5 / 6.53 / 7.5 | read, no problem |
| Open Food Facts | 8901030900334 | Knorr Chicken Delite (Knorr) | 21.25 / 0.63 / 4.31 / 0.25 / 0.25 | refused: basis unclear (as prepared or as sold) |
| Open Food Facts | 8901058025408 | Maggie Masala (Maggi) | 166 / 4.2 / 30.7 / 2.9 / 9.1 | refused: basis unclear |
