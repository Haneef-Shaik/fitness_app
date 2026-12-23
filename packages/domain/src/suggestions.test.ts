import assert from 'node:assert/strict';
import test from 'node:test';
import {
  QUALIFIED_REVIEWS,
  TARGET_ESTIMATE_RULE,
  hasQualifiedReview,
  type QualifiedReview,
} from './suggestions.ts';
import { ACTIVITY_FACTORS, GOAL_ADJUSTMENTS, MACRO_SHARES, estimateTarget } from './targets.ts';

const review: QualifiedReview = {
  suggestion: 'target_estimate',
  ruleVersion: TARGET_ESTIMATE_RULE,
  reviewer: 'A. Reviewer',
  qualification: 'Registered dietitian',
  reviewedOn: '2027-01-02',
  reference: 'docs/evidence/OW-6/estimate-review.pdf',
};
const allows = (record: QualifiedReview, today = '2027-02-01') =>
  hasQualifiedReview('target_estimate', TARGET_ESTIMATE_RULE, [record], today);

test('no qualified review is recorded, so no personalised suggestion is allowed', () => {
  assert.deepEqual(QUALIFIED_REVIEWS, []);
  assert.equal(hasQualifiedReview('target_estimate', TARGET_ESTIMATE_RULE), false);
});

test('a complete record for the current rule allows the suggestion', () => {
  assert.equal(allows(review), true);
});

test('a review of an older rule does not cover the current one', () => {
  assert.equal(allows({ ...review, ruleVersion: 'target-estimate-v0' }), false);
});

test('a record missing who, their qualification or where the review is kept does not count', () => {
  for (const field of ['reviewer', 'qualification', 'reference'] as const) {
    assert.equal(allows({ ...review, [field]: '' }), false, field);
    assert.equal(allows({ ...review, [field]: '   ' }), false, `${field} blank`);
  }
});

test('a record dated in the future, or with no real date, does not count', () => {
  assert.equal(allows({ ...review, reviewedOn: '2027-02-02' }, '2027-02-01'), false);
  assert.equal(allows({ ...review, reviewedOn: '2027-02-01' }, '2027-02-01'), true);
  assert.equal(allows({ ...review, reviewedOn: '2027-13-40' }), false);
  // A date that parses by rolling over into the next month is still no date.
  assert.equal(allows({ ...review, reviewedOn: '2027-02-30' }, '2027-03-31'), false);
  assert.equal(allows({ ...review, reviewedOn: 'soon' }), false);
});

// A change to what the estimate computes is a new rule: bump TARGET_ESTIMATE_RULE, which voids older reviews.
test('the reviewed rule is pinned to its version', () => {
  assert.equal(TARGET_ESTIMATE_RULE, 'target-estimate-2026-12-23');
  assert.deepEqual(ACTIVITY_FACTORS, {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    veryActive: 1.9,
  });
  assert.deepEqual(GOAL_ADJUSTMENTS, { loss: -0.1, maintenance: 0, gain: 0.1 });
  assert.deepEqual(MACRO_SHARES, { protein: 0.25, fat: 0.25, carbs: 0.5 });
  const estimate = estimateTarget({
    constant: 5,
    weightKg: 72.4,
    heightCm: 175,
    ageYears: 25,
    activity: 'moderate',
    goal: 'gain',
    adjustment: null,
  });
  assert.deepEqual(
    estimate && [estimate.kcal, estimate.protein, estimate.carbs, estimate.fat],
    [2895, 181, 362, 80],
  );
});
