import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aiAnalysisSchema,
  aiConfirmCommandSchema,
  aiConsentDecisionSchema,
  aiModelOutputSchema,
  aiSubmitRequestSchema,
  confidenceBand,
  confirmItem,
  initiallySelected,
  isOpenAnalysis,
  needsReview,
  rescaleCandidate,
  type AiCandidate,
} from './foodAi.ts';

const ID = '3b2a1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const OTHER = '9c1f7e2a-1b2c-4d3e-8f90-a1b2c3d4e5f6';
const nutrients = { kcal: 140, protein: 12, carbs: 1, fat: 10, fibre: null };
const candidate = (over: Partial<AiCandidate> = {}): AiCandidate => ({
  id: ID,
  name: 'egg',
  quantity: 2,
  unit: 'piece',
  foodId: null,
  foodVersion: null,
  nutrients,
  detectionConfidence: 0.9,
  resolution: 'model',
  assumptions: [],
  userCorrected: false,
  ...over,
});

test('the confidence bands are High at 0.80, Review from 0.50 and Unsure below or missing', () => {
  assert.equal(confidenceBand(0.8), 'high');
  assert.equal(confidenceBand(0.7999), 'review');
  assert.equal(confidenceBand(0.5), 'review');
  assert.equal(confidenceBand(0.4999), 'unsure');
  assert.equal(confidenceBand(null), 'unsure');
});

test('an unsure item, or one with no portion or no nutrition, starts unticked and needs review', () => {
  assert.equal(initiallySelected(candidate()), true);
  assert.equal(initiallySelected(candidate({ detectionConfidence: 0.6 })), true);
  for (const bad of [
    candidate({ detectionConfidence: 0.3 }),
    candidate({ detectionConfidence: null }),
    candidate({ quantity: null }),
    candidate({ unit: null }),
    candidate({ nutrients: { kcal: null, protein: null, carbs: null, fat: null, fibre: null } }),
  ]) {
    assert.equal(initiallySelected(bad), false);
    assert.equal(needsReview(bad), true);
  }
  assert.equal(needsReview(candidate({ detectionConfidence: 0.95 })), false);
  assert.equal(needsReview(candidate({ detectionConfidence: 0.6 })), true);
});

test('a new quantity rescales the known values only, with no other model call', () => {
  const out = rescaleCandidate(candidate(), 3);
  assert.deepEqual(out.nutrients, { kcal: 210, protein: 18, carbs: 1.5, fat: 15, fibre: null });
  assert.equal(out.quantity, 3);
  // Without an earlier quantity there is nothing to scale by: the values stay.
  assert.deepEqual(rescaleCandidate(candidate({ quantity: null }), 3).nutrients, nutrients);
  assert.throws(() => rescaleCandidate(candidate(), 0));
});

test('a model answer is bounded and carries nothing but the food fields', () => {
  const item = {
    name: 'egg',
    quantity: 2,
    unit: 'piece',
    nutrients,
    confidence: 0.9,
    assumptions: ['large'],
  };
  assert.ok(aiModelOutputSchema.parse({ isFood: true, items: [item] }));
  for (const bad of [
    { isFood: true, items: [{ ...item, command: 'log' }] },
    { isFood: true, items: [{ ...item, quantity: -1 }] },
    { isFood: true, items: [{ ...item, confidence: 1.5 }] },
    { isFood: true, items: [{ ...item, name: '' }] },
    { isFood: true, items: [{ ...item, nutrients: { ...nutrients, kcal: -5 } }] },
    { isFood: true, items: Array.from({ length: 31 }, () => item) },
    { isFood: true },
    'log two eggs',
  ])
    assert.equal(aiModelOutputSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

test('a submit holds text or a photo, never both, and no user id', () => {
  const base = { id: ID, operationId: OTHER, date: '2027-01-02', category: 'lunch' };
  const at = { ...base, timezone: 'Asia/Kolkata' };
  assert.ok(aiSubmitRequestSchema.parse({ ...at, kind: 'text', text: '2 eggs' }));
  assert.ok(aiSubmitRequestSchema.parse({ ...at, kind: 'photo', assetId: ID }));
  for (const bad of [
    { ...at, kind: 'text', text: '  ' },
    { ...at, kind: 'text', text: 'x'.repeat(2001) },
    { ...at, kind: 'text', text: 'egg', assetId: ID },
    { ...at, kind: 'photo' },
    { ...at, kind: 'text', text: 'egg', userId: ID },
  ])
    assert.equal(aiSubmitRequestSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

test('a confirmation names at least one row, each candidate once, with its own meal item id', () => {
  const item = confirmItem(candidate(), OTHER);
  assert.deepEqual(item, {
    candidateId: ID,
    mealItemId: OTHER,
    name: 'egg',
    quantity: 2,
    unit: 'piece',
    foodId: null,
    foodVersion: null,
    nutrients,
  });
  const command = { operationId: OTHER, analysisId: ID, items: [item] };
  assert.ok(aiConfirmCommandSchema.parse(command));
  assert.equal(aiConfirmCommandSchema.safeParse({ ...command, items: [] }).success, false);
  assert.equal(
    aiConfirmCommandSchema.safeParse({ ...command, items: [item, item] }).success,
    false,
  );
  // A row with no amount cannot be confirmed: the member gives one first.
  assert.throws(() => confirmItem(candidate({ quantity: null }), OTHER));
});

test('an analysis view parses what the server returns, and open means queued or processing', () => {
  const view = {
    id: ID,
    kind: 'text',
    status: 'ready',
    text: '2 eggs',
    assetId: null,
    date: '2027-01-02',
    category: 'lunch',
    timezone: 'Asia/Kolkata',
    acceptedAt: '2027-01-02T06:00:00.123456+00:00',
    finishedAt: null,
    deadline: '2027-01-02T06:05:00+00:00',
    model: 'claude-opus-5-6',
    promptVersion: 'food-v1',
    failureCode: null,
    cancelRequested: false,
    retryOf: null,
    dismissed: false,
    deleted: false,
    proposalVersion: 1,
    candidates: [candidate()],
    confirmed: [{ candidateId: ID, mealItemId: OTHER, corrected: false }],
  };
  assert.ok(aiAnalysisSchema.parse(view));
  assert.equal(isOpenAnalysis('queued'), true);
  assert.equal(isOpenAnalysis('processing'), true);
  assert.equal(isOpenAnalysis('ready'), false);
  assert.equal(aiConsentDecisionSchema.safeParse('declined').success, false);
});
