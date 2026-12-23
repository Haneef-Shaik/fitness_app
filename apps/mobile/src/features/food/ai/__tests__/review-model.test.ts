import type { AiAnalysis, AiCandidate, Food } from '@fitlog/domain';
import {
  confirmItems,
  editNutrient,
  manualRow,
  reviewRows,
  rowNutrients,
  setName,
  setQuantity,
  setUnit,
  applyFood,
  rowBand,
} from '../review-model';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
beforeEach(() => {
  n = 0;
});

const candidate = (over: Partial<AiCandidate> = {}): AiCandidate => ({
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Egg',
  quantity: 2,
  unit: 'piece',
  foodId: null,
  foodVersion: null,
  nutrients: { kcal: 156, protein: 12, carbs: 1, fat: 11, fibre: null },
  detectionConfidence: 0.93,
  resolution: 'model',
  assumptions: ['boiled'],
  userCorrected: false,
  ...over,
});
const analysis = (
  candidates: AiCandidate[],
  confirmed: AiAnalysis['confirmed'] = [],
): Pick<AiAnalysis, 'candidates' | 'confirmed'> => ({ candidates, confirmed });
const unsure = candidate({
  id: '10000000-0000-4000-8000-000000000002',
  name: 'Sabzi',
  quantity: null,
  unit: null,
  nutrients: { kcal: null, protein: null, carbs: null, fat: null, fibre: null },
  detectionConfidence: 0.3,
});

describe('reviewRows', () => {
  it('ticks complete confident rows, leaves unsure ones and confirmed ones unticked', () => {
    const done = candidate({ id: '10000000-0000-4000-8000-000000000003' });
    const rows = reviewRows(
      analysis(
        [candidate(), unsure, done],
        [{ candidateId: done.id, mealItemId: newId(), corrected: false }],
      ),
      newId,
    );
    expect(rows.map((r) => [r.selected, r.confirmed])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
    expect(new Set(rows.map((r) => r.mealItemId)).size).toBe(3);
  });
});

describe('editing a row', () => {
  const row = () =>
    reviewRows(analysis([candidate({ foodId: newId(), foodVersion: 2 })]), newId)[0]!;

  it('scales the values with the quantity and keeps the catalogue food', () => {
    const next = setQuantity(row(), '3');
    expect(rowNutrients(next).kcal).toBe('234');
    expect(next.foodId).not.toBeNull();
    // back again: no drift from the rounding in between
    expect(rowNutrients(setQuantity(next, '2')).kcal).toBe('156');
  });
  it('keeps the values while the quantity is blank or not a number', () => {
    expect(rowNutrients(setQuantity(row(), '')).kcal).toBe('156');
    expect(rowNutrients(setQuantity(row(), 'two')).kcal).toBe('156');
  });
  it('drops the catalogue food when the name, unit or a value changes', () => {
    for (const next of [
      setName(row(), 'Omelette'),
      setUnit(row(), 'g'),
      editNutrient(row(), 'kcal', '200'),
    ]) {
      expect([next.foodId, next.foodVersion]).toEqual([null, null]);
    }
  });
  it('keeps a typed value and scales it from the quantity it was typed at', () => {
    const typed = editNutrient(setQuantity(row(), '4'), 'kcal', '300');
    expect(rowNutrients(typed).kcal).toBe('300');
    expect(rowNutrients(setQuantity(typed, '2')).kcal).toBe('150');
  });
  it('takes a catalogue food: its name, reference amount, unit and values', () => {
    const food = {
      id: newId(),
      version: 4,
      name: 'Paneer',
      referenceQuantity: 100,
      referenceUnit: 'g',
      nutrients: { kcal: 265, protein: 18, carbs: 1, fat: 21, fibre: 0 },
    } as Food;
    const next = applyFood(row(), food);
    expect([next.name, next.quantity, next.unit, next.foodId, next.foodVersion]).toEqual([
      'Paneer',
      '100',
      'g',
      food.id,
      4,
    ]);
    expect(rowNutrients(next).kcal).toBe('265');
    expect(next.selected).toBe(true);
  });
});

describe('confirmItems', () => {
  it('sends only the ticked rows not yet confirmed, with numbers and blanks as unknown', () => {
    const rows = reviewRows(analysis([candidate(), unsure]), newId);
    const items = confirmItems(rows);
    expect(items.ok && items.items).toEqual([
      {
        candidateId: rows[0]!.candidateId,
        mealItemId: rows[0]!.mealItemId,
        name: 'Egg',
        quantity: 2,
        unit: 'piece',
        foodId: null,
        foodVersion: null,
        nutrients: { kcal: 156, protein: 12, carbs: 1, fat: 11, fibre: null },
      },
    ]);
  });
  it('refuses a ticked row without a name, a positive quantity, a unit or any value, naming the row', () => {
    const base = reviewRows(analysis([candidate()]), newId)[0]!;
    for (const bad of [
      setName(base, ' '),
      setQuantity(base, '0'),
      setQuantity(base, 'x'),
      setUnit(base, ''),
      {
        ...base,
        basis: { ...base.basis, values: { kcal: '', protein: '', carbs: '', fat: '', fibre: '' } },
      },
    ]) {
      expect(confirmItems([bad])).toEqual({ ok: false, candidateId: base.candidateId });
    }
  });
  it('has nothing to send when nothing is ticked', () => {
    const rows = reviewRows(analysis([unsure]), newId);
    expect(confirmItems(rows)).toEqual({ ok: false, candidateId: null });
  });
  it('sends a row the member added', () => {
    const added = manualRow(newId);
    const filled = editNutrient(
      setUnit(setQuantity(setName(added, 'Chai'), '1'), 'cup'),
      'kcal',
      '90',
    );
    const out = confirmItems([filled]);
    expect(out.ok && out.items[0]).toMatchObject({ name: 'Chai', quantity: 1, unit: 'cup' });
    expect(out.ok && out.items[0]!.candidateId).toBe(added.candidateId);
  });
});

describe('typing a quantity', () => {
  it('never scales values that have no basis, keystroke by keystroke', () => {
    let row = editNutrient(manualRow(newId), 'kcal', '300');
    for (const typed of ['1', '15', '150']) {
      row = setQuantity(row, typed);
      expect(rowNutrients(row).kcal).toBe('300');
    }
  });
});

describe('rowBand', () => {
  it('never calls a row without a portion or values "high"', () => {
    const row = reviewRows(analysis([candidate()]), newId)[0]!;
    expect(rowBand(row)).toBe('high');
    expect(rowBand(setQuantity(row, ''))).toBe('review');
    expect(rowBand(setUnit(row, ''))).toBe('review');
    expect(rowBand(reviewRows(analysis([unsure]), newId)[0]!)).toBe('unsure');
  });
});
