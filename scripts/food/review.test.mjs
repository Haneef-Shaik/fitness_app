import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewRecord, RULES, dedupeByKey } from './review.mjs';

const good = {
  name: 'Toor dal',
  brand: 'Tata Sampann',
  nutrients: { kcal: 340, protein: 22, carbs: 57, fat: 1.5, fibre: 15 },
  portions: [{ name: '30 g', quantity: 30, unit: 'g' }],
};
const verdict = (patch) => reviewRecord({ ...good, ...patch });

test('a complete, plausible record is accepted with no reasons', () => {
  assert.deepEqual(verdict({}), { accepted: true, reasons: [] });
});

test('name: too short, no letters, a link or too long are refused', () => {
  for (const name of ['', 'a', '1234', 'see www.example.com', 'x'.repeat(101)])
    assert.ok(verdict({ name }).reasons.includes(RULES.name), name);
});

test('energy: a record that does not state kcal is refused, not given 0; zero kcal is allowed when stated', () => {
  assert.ok(
    verdict({ nutrients: { ...good.nutrients, kcal: null } }).reasons.includes(RULES.energy),
  );
  assert.equal(
    verdict({ nutrients: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: null } }).accepted,
    true,
  );
  assert.ok(
    verdict({ nutrients: { ...good.nutrients, kcal: 950 } }).reasons.includes(RULES.energy),
  );
});

test('range: a negative or over-100 g macro is refused; unknown macros are allowed', () => {
  assert.ok(
    verdict({ nutrients: { ...good.nutrients, protein: 120 } }).reasons.includes(RULES.range),
  );
  assert.ok(verdict({ nutrients: { ...good.nutrients, fibre: -1 } }).reasons.includes(RULES.range));
  assert.equal(
    verdict({ nutrients: { kcal: 340, protein: null, carbs: null, fat: null, fibre: null } })
      .accepted,
    true,
  );
});

test('mass: macros that add up to more than 100 g in 100 g are refused', () => {
  assert.ok(
    verdict({
      nutrients: { kcal: 600, protein: 40, carbs: 50, fat: 30, fibre: 1 },
    }).reasons.includes(RULES.mass),
  );
});

test('energy check: the PRD gap rule (over 20 kcal and over 20 percent against 4P+4C+9F) refuses a mismatch', () => {
  assert.ok(
    verdict({
      nutrients: { kcal: 700, protein: 22, carbs: 57, fat: 1.5, fibre: 15 },
    }).reasons.includes(RULES.atwater),
  );
  assert.equal(
    verdict({ nutrients: { kcal: 350, protein: 22, carbs: 57, fat: 1.5, fibre: 15 } }).accepted,
    true,
  );
  // not checked when a macro is unknown: nothing is assumed to be zero
  assert.equal(
    verdict({ nutrients: { kcal: 700, protein: 22, carbs: null, fat: 1.5, fibre: null } }).accepted,
    true,
  );
});

test('portions: a malformed portion is refused', () => {
  for (const portions of [
    [{ name: '', quantity: 5, unit: 'g' }],
    [{ name: 'cup', quantity: 0, unit: 'g' }],
    [{ name: 'cup', quantity: 200, unit: 'ml' }],
  ])
    assert.ok(verdict({ portions }).reasons.includes(RULES.portions));
});

test('dedupeByKey keeps the most complete of two records that are the same food and counts what it drops', () => {
  const sparse = { ...good, nutrients: { ...good.nutrients, fibre: null }, portions: [], id: 'b' };
  const full = { ...good, id: 'a' };
  const out = dedupeByKey([sparse, full, { ...good, name: 'Moong dal', id: 'c' }]);
  assert.deepEqual(out.kept.map((r) => r.id).sort(), ['a', 'c']);
  assert.equal(out.dropped, 1);
});
