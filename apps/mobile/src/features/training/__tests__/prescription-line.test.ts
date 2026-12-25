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

  const of = (type: 'timed' | 'distance', change: Partial<Prescription>): Prescription => ({
    ...rx(1, 1),
    exercise: { ...bench, type, loadBasis: 'none' },
    loadKg: null,
    restSeconds: 60,
    ...change,
  });
  it('names a hold by its time, never as one rep', () => {
    expect(prescriptionLine(of('timed', { durationSeconds: 30 }))).toBe('3 × 30 s · rest 60 s');
  });
  it('counts the holds when the plan sets no time', () => {
    expect(prescriptionLine(of('timed', {}))).toBe('3 holds · rest 60 s');
    expect(prescriptionLine(of('timed', { sets: 1 }))).toBe('1 hold · rest 60 s');
  });
  it('names a distance, else its time, else the sets', () => {
    expect(prescriptionLine(of('distance', { distanceMetres: 400, durationSeconds: 90 }))).toBe(
      '3 × 400 m · rest 60 s',
    );
    expect(prescriptionLine(of('distance', { durationSeconds: 90 }))).toBe('3 × 90 s · rest 60 s');
    expect(prescriptionLine(of('distance', {}))).toBe('3 sets · rest 60 s');
  });
});
