import type { Prescription } from '@fitlog/domain';
import { prescriptionLine } from '../programmes/prescription-line';
import { exercise } from './train-fixtures';

const bench = exercise();

const rx = (repsMin: number, repsMax: number): Prescription => ({
  id: '40000000-0000-4000-8000-000000000001',
  exercise: bench,
  sets: 3,
  repsMin,
  repsMax,
  loadKg: 60,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
});

describe('prescriptionLine', () => {
  it('names one rep target once, not as a range from 8 to 8', () => {
    expect(prescriptionLine(rx(8, 8))).toBe('3 × 8 reps · rest 90 s');
  });
  it('names a range when the minimum and maximum differ', () => {
    expect(prescriptionLine(rx(8, 12))).toBe('3 × 8 to 12 reps · rest 90 s');
  });
});
