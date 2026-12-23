import { emptyMemberData, type MemberData } from '@/data/types';
import type {
  MealItem,
  NutritionTarget,
  Occurrence,
  Programme,
  WorkoutSession,
} from '@fitlog/domain';

export const USER = '11111111-1111-4111-8111-111111111111';
export const OTHER_USER = '22222222-2222-4222-8222-222222222222';
export const ZONE = 'Asia/Kolkata';
/** Thursday 24 December 2026, 21:40 in Kolkata. */
export const NOW = new Date('2026-12-24T16:10:00.000Z');
export const TODAY = '2026-12-24';

export function meal(protein: number | null, over: Record<string, unknown> = {}): MealItem {
  return {
    localDate: TODAY,
    nutrients: { kcal: 100, protein, carbs: null, fat: null, fibre: null },
    confirmed: true,
    deletedAt: null,
    ...over,
  } as unknown as MealItem;
}

export function target(protein: number | null): NutritionTarget {
  return {
    effectiveDate: '2026-12-01',
    kcal: null,
    protein,
    carbs: null,
    fat: null,
    fibre: null,
  } as unknown as NutritionTarget;
}

export function session(
  over: Partial<WorkoutSession> & { setCount?: number } = {},
): WorkoutSession {
  const { setCount = 0, ...rest } = over;
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Push day',
    status: 'in_progress',
    localDate: TODAY,
    startedAt: '2026-12-24T12:00:00.000Z',
    deletedAt: null,
    instances: [],
    sets: Array.from({ length: setCount }, () => ({ deletedAt: null })),
    ...rest,
  } as unknown as WorkoutSession;
}

export const programme: Programme = {
  id: 'p1',
  days: [{ id: 'd1', name: 'Leg day', exercises: [{}, {}, {}] }],
} as unknown as Programme;

export function occurrence(over: Partial<Occurrence> = {}): Occurrence {
  return {
    id: 'o1',
    programmeId: 'p1',
    dayId: 'd1',
    date: TODAY,
    status: 'pending',
    sessionId: null,
    ...over,
  } as unknown as Occurrence;
}

export function memberData(over: Partial<MemberData> = {}): MemberData {
  return { ...emptyMemberData(), ...over };
}
