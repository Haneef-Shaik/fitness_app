# AI-2 · food-estimate error by model

**FIXTURE DATA.** Invented meals answered by stand-in providers. These numbers prove the script and are not a measurement of any model.

Meals: 6 (6 as text, 1 as photo). Prompt: food-v1. Spend cap: $1.000000.

Errors compare a whole meal with what was weighed. "Scored 5/6" means 5 of 6 attempted meals had a value on both sides; an unknown value is never read as zero.

## Models side by side

Rank the models from these tables only. Each row counts the same meals for every model: for a nutrient, total absolute error ÷ total weighed over the meals that every model gave a value for; for portion error, the mean error of the amount over the meals where every model used a unit that can be compared. Lower is closer.

### text

| class | nutrient | meals | stand-in-a | stand-in-b |
| --- | --- | --- | --- | --- |
| all | kcal | 4 | 10.0% | 15.3% |
| all | protein | 4 | 10.0% | 15.8% |
| all | carbs | 4 | 10.0% | 14.1% |
| all | fat | 4 | 10.0% | 18.7% |
| all | fibre | 2 | 10.0% | 12.0% |
| bread | kcal | 1 | 10.0% | 0.0% |
| bread | protein | 1 | 10.0% | 0.0% |
| bread | carbs | 1 | 10.0% | 0.0% |
| bread | fat | 1 | 10.0% | 0.0% |
| bread | fibre | 1 | 10.0% | 0.0% |
| rice | kcal | 0 | - | - |
| rice | protein | 0 | - | - |
| rice | carbs | 0 | - | - |
| rice | fat | 0 | - | - |
| rice | fibre | 0 | - | - |
| dal | kcal | 1 | 10.0% | 20.0% |
| dal | protein | 1 | 10.0% | 20.0% |
| dal | carbs | 1 | 10.0% | 20.0% |
| dal | fat | 1 | 10.0% | 20.0% |
| dal | fibre | 0 | - | - |
| sabzi | kcal | 0 | - | - |
| sabzi | protein | 0 | - | - |
| sabzi | carbs | 0 | - | - |
| sabzi | fat | 0 | - | - |
| sabzi | fibre | 0 | - | - |
| snack | kcal | 1 | 10.0% | 20.0% |
| snack | protein | 1 | 10.0% | 20.0% |
| snack | carbs | 1 | 10.0% | 20.0% |
| snack | fat | 1 | 10.0% | 20.0% |
| snack | fibre | 0 | - | - |
| thali | kcal | 1 | 10.0% | 20.0% |
| thali | protein | 1 | 10.0% | 20.0% |
| thali | carbs | 1 | 10.0% | 20.0% |
| thali | fat | 1 | 10.0% | 20.0% |
| thali | fibre | 1 | 10.0% | 20.0% |

### text: portion error

| class | meals | stand-in-a | stand-in-b |
| --- | --- | --- | --- |
| all | 1 | 0.0% | 0.0% |
| bread | 1 | 0.0% | 0.0% |
| rice | 0 | - | - |
| dal | 0 | - | - |
| sabzi | 0 | - | - |
| snack | 0 | - | - |
| thali | 0 | - | - |

### photo

| class | nutrient | meals | stand-in-a | stand-in-b |
| --- | --- | --- | --- | --- |
| all | kcal | 1 | 20.0% | 20.0% |
| all | protein | 1 | 20.0% | 20.0% |
| all | carbs | 1 | 20.0% | 20.0% |
| all | fat | 1 | 20.0% | 20.0% |
| all | fibre | 1 | 20.0% | 20.0% |
| rice | kcal | 1 | 20.0% | 20.0% |
| rice | protein | 1 | 20.0% | 20.0% |
| rice | carbs | 1 | 20.0% | 20.0% |
| rice | fat | 1 | 20.0% | 20.0% |
| rice | fibre | 1 | 20.0% | 20.0% |

### photo: portion error

| class | meals | stand-in-a | stand-in-b |
| --- | --- | --- | --- |
| all | 0 | - | - |
| rice | 0 | - | - |

## Failed detection and portion error

Failed: the model saw no food, or its answer could not be used. Portion error is counted only where the answer used grams or the meal's own count unit. From here down each model is scored on its own answers, so the errors do not rank the models.

| model | input | class | answered | failed | not answered | portion error, own answers (n): not comparable across models |
| --- | --- | --- | --- | --- | --- | --- |
| stand-in-a | text | all | 6/6 | 0 | 0 | 8.0% (5) |
| stand-in-a | text | bread | 1/1 | 0 | 0 | 0.0% (1) |
| stand-in-a | text | rice | 1/1 | 0 | 0 | 10.0% (1) |
| stand-in-a | text | dal | 1/1 | 0 | 0 | 10.0% (1) |
| stand-in-a | text | sabzi | 1/1 | 0 | 0 | 10.0% (1) |
| stand-in-a | text | snack | 1/1 | 0 | 0 | 10.0% (1) |
| stand-in-a | text | thali | 1/1 | 0 | 0 | - (0) |
| stand-in-a | photo | all | 1/1 | 0 | 0 | - (0) |
| stand-in-a | photo | rice | 1/1 | 0 | 0 | - (0) |
| stand-in-b | text | all | 4/6 | 2 (NOT_FOOD 1, OUTPUT_TRUNCATED 1) | 0 | 0.0% (1) |
| stand-in-b | text | bread | 1/1 | 0 | 0 | 0.0% (1) |
| stand-in-b | text | rice | 0/1 | 1 (NOT_FOOD 1) | 0 | - (0) |
| stand-in-b | text | dal | 1/1 | 0 | 0 | - (0) |
| stand-in-b | text | sabzi | 0/1 | 1 (OUTPUT_TRUNCATED 1) | 0 | - (0) |
| stand-in-b | text | snack | 1/1 | 0 | 0 | - (0) |
| stand-in-b | text | thali | 1/1 | 0 | 0 | - (0) |
| stand-in-b | photo | all | 1/1 | 0 | 0 | 20.0% (1) |
| stand-in-b | photo | rice | 1/1 | 0 | 0 | 20.0% (1) |

## Error per nutrient and dish class

Units: kcal for energy, grams for the rest. A plus sign in the signed error means the model says too much.

| model | input | class | nutrient | scored | mean error | signed | error ÷ weighed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| stand-in-a | text | all | kcal | 6/6 | 26.4 | +26.4 | 10.0% |
| stand-in-a | text | all | protein | 6/6 | 0.9 | +0.9 | 10.0% |
| stand-in-a | text | all | carbs | 6/6 | 4.4 | +4.4 | 10.0% |
| stand-in-a | text | all | fat | 6/6 | 0.6 | +0.6 | 10.0% |
| stand-in-a | text | all | fibre | 5/6 | 0.7 | +0.7 | 10.0% |
| stand-in-a | text | bread | kcal | 1/1 | 30.0 | +30.0 | 10.0% |
| stand-in-a | text | bread | protein | 1/1 | 1.0 | +1.0 | 10.0% |
| stand-in-a | text | bread | carbs | 1/1 | 6.0 | +6.0 | 10.0% |
| stand-in-a | text | bread | fat | 1/1 | 0.2 | +0.2 | 10.0% |
| stand-in-a | text | bread | fibre | 1/1 | 1.0 | +1.0 | 10.0% |
| stand-in-a | text | rice | kcal | 1/1 | 18.0 | +18.0 | 10.0% |
| stand-in-a | text | rice | protein | 1/1 | 0.4 | +0.4 | 10.0% |
| stand-in-a | text | rice | carbs | 1/1 | 4.0 | +4.0 | 10.0% |
| stand-in-a | text | rice | fat | 1/1 | 0.1 | +0.1 | 10.0% |
| stand-in-a | text | rice | fibre | 1/1 | 0.1 | +0.1 | 10.0% |
| stand-in-a | text | dal | kcal | 1/1 | 21.5 | +21.5 | 10.0% |
| stand-in-a | text | dal | protein | 1/1 | 1.2 | +1.2 | 10.0% |
| stand-in-a | text | dal | carbs | 1/1 | 3.0 | +3.0 | 10.0% |
| stand-in-a | text | dal | fat | 1/1 | 0.5 | +0.5 | 10.0% |
| stand-in-a | text | dal | fibre | 1/1 | 0.5 | +0.5 | 10.0% |
| stand-in-a | text | sabzi | kcal | 1/1 | 12.5 | +12.5 | 10.0% |
| stand-in-a | text | sabzi | protein | 1/1 | 0.2 | +0.2 | 10.0% |
| stand-in-a | text | sabzi | carbs | 1/1 | 1.8 | +1.8 | 10.0% |
| stand-in-a | text | sabzi | fat | 1/1 | 0.5 | +0.5 | 10.0% |
| stand-in-a | text | sabzi | fibre | 1/1 | 0.2 | +0.2 | 10.0% |
| stand-in-a | text | snack | kcal | 1/1 | 25.0 | +25.0 | 10.0% |
| stand-in-a | text | snack | protein | 1/1 | 0.4 | +0.4 | 10.0% |
| stand-in-a | text | snack | carbs | 1/1 | 2.5 | +2.5 | 10.0% |
| stand-in-a | text | snack | fat | 1/1 | 1.5 | +1.5 | 10.0% |
| stand-in-a | text | snack | fibre | 0/1 | - | - | - |
| stand-in-a | text | thali | kcal | 1/1 | 51.5 | +51.5 | 10.0% |
| stand-in-a | text | thali | protein | 1/1 | 2.2 | +2.2 | 10.0% |
| stand-in-a | text | thali | carbs | 1/1 | 9.0 | +9.0 | 10.0% |
| stand-in-a | text | thali | fat | 1/1 | 0.8 | +0.8 | 10.0% |
| stand-in-a | text | thali | fibre | 1/1 | 1.5 | +1.5 | 10.0% |
| stand-in-a | photo | all | kcal | 1/1 | 36.0 | +36.0 | 20.0% |
| stand-in-a | photo | all | protein | 1/1 | 0.7 | +0.7 | 20.0% |
| stand-in-a | photo | all | carbs | 1/1 | 8.0 | +8.0 | 20.0% |
| stand-in-a | photo | all | fat | 1/1 | 0.1 | +0.1 | 20.0% |
| stand-in-a | photo | all | fibre | 1/1 | 0.1 | +0.1 | 20.0% |
| stand-in-a | photo | rice | kcal | 1/1 | 36.0 | +36.0 | 20.0% |
| stand-in-a | photo | rice | protein | 1/1 | 0.7 | +0.7 | 20.0% |
| stand-in-a | photo | rice | carbs | 1/1 | 8.0 | +8.0 | 20.0% |
| stand-in-a | photo | rice | fat | 1/1 | 0.1 | +0.1 | 20.0% |
| stand-in-a | photo | rice | fibre | 1/1 | 0.1 | +0.1 | 20.0% |
| stand-in-b | text | all | kcal | 4/6 | 49.0 | -49.0 | 15.3% |
| stand-in-b | text | all | protein | 4/6 | 1.9 | -1.9 | 15.8% |
| stand-in-b | text | all | carbs | 4/6 | 7.3 | -7.3 | 14.1% |
| stand-in-b | text | all | fat | 4/6 | 1.4 | -1.4 | 18.7% |
| stand-in-b | text | all | fibre | 2/6 | 1.5 | -1.5 | 12.0% |
| stand-in-b | text | bread | kcal | 1/1 | 0.0 | 0.0 | 0.0% |
| stand-in-b | text | bread | protein | 1/1 | 0.0 | 0.0 | 0.0% |
| stand-in-b | text | bread | carbs | 1/1 | 0.0 | 0.0 | 0.0% |
| stand-in-b | text | bread | fat | 1/1 | 0.0 | 0.0 | 0.0% |
| stand-in-b | text | bread | fibre | 1/1 | 0.0 | 0.0 | 0.0% |
| stand-in-b | text | rice | kcal | 0/1 | - | - | - |
| stand-in-b | text | rice | protein | 0/1 | - | - | - |
| stand-in-b | text | rice | carbs | 0/1 | - | - | - |
| stand-in-b | text | rice | fat | 0/1 | - | - | - |
| stand-in-b | text | rice | fibre | 0/1 | - | - | - |
| stand-in-b | text | dal | kcal | 1/1 | 43.0 | -43.0 | 20.0% |
| stand-in-b | text | dal | protein | 1/1 | 2.4 | -2.4 | 20.0% |
| stand-in-b | text | dal | carbs | 1/1 | 6.0 | -6.0 | 20.0% |
| stand-in-b | text | dal | fat | 1/1 | 1.1 | -1.1 | 20.0% |
| stand-in-b | text | dal | fibre | 0/1 | - | - | - |
| stand-in-b | text | sabzi | kcal | 0/1 | - | - | - |
| stand-in-b | text | sabzi | protein | 0/1 | - | - | - |
| stand-in-b | text | sabzi | carbs | 0/1 | - | - | - |
| stand-in-b | text | sabzi | fat | 0/1 | - | - | - |
| stand-in-b | text | sabzi | fibre | 0/1 | - | - | - |
| stand-in-b | text | snack | kcal | 1/1 | 50.0 | -50.0 | 20.0% |
| stand-in-b | text | snack | protein | 1/1 | 0.8 | -0.8 | 20.0% |
| stand-in-b | text | snack | carbs | 1/1 | 5.0 | -5.0 | 20.0% |
| stand-in-b | text | snack | fat | 1/1 | 3.0 | -3.0 | 20.0% |
| stand-in-b | text | snack | fibre | 0/1 | - | - | - |
| stand-in-b | text | thali | kcal | 1/1 | 103.0 | -103.0 | 20.0% |
| stand-in-b | text | thali | protein | 1/1 | 4.4 | -4.4 | 20.0% |
| stand-in-b | text | thali | carbs | 1/1 | 18.0 | -18.0 | 20.0% |
| stand-in-b | text | thali | fat | 1/1 | 1.5 | -1.5 | 20.0% |
| stand-in-b | text | thali | fibre | 1/1 | 3.0 | -3.0 | 20.0% |
| stand-in-b | photo | all | kcal | 1/1 | 36.0 | -36.0 | 20.0% |
| stand-in-b | photo | all | protein | 1/1 | 0.7 | -0.7 | 20.0% |
| stand-in-b | photo | all | carbs | 1/1 | 8.0 | -8.0 | 20.0% |
| stand-in-b | photo | all | fat | 1/1 | 0.1 | -0.1 | 20.0% |
| stand-in-b | photo | all | fibre | 1/1 | 0.1 | -0.1 | 20.0% |
| stand-in-b | photo | rice | kcal | 1/1 | 36.0 | -36.0 | 20.0% |
| stand-in-b | photo | rice | protein | 1/1 | 0.7 | -0.7 | 20.0% |
| stand-in-b | photo | rice | carbs | 1/1 | 8.0 | -8.0 | 20.0% |
| stand-in-b | photo | rice | fat | 1/1 | 0.1 | -0.1 | 20.0% |
| stand-in-b | photo | rice | fibre | 1/1 | 0.1 | -0.1 | 20.0% |

## Measured cost and time

| model | calls billed | spent | held (billing unknown) | per billed call | median s | p95 s |
| --- | --- | --- | --- | --- | --- | --- |
| stand-in-a | 7 | $0.001400 | $0.000000 | $0.000200 | - | - |
| stand-in-b | 7 | $0.001400 | $0.000000 | $0.000200 | - | - |

Human correction rate (PRD 10.3) needs a person and is not computed here: see the protocol, step 7.

