import type { FoodFavourite, Recipe } from './food-reads';
import type {
  BodyEntry,
  Exercise,
  Food,
  Goal,
  NutritionTarget,
  Occurrence,
  Operation,
  Programme,
  WorkoutSession,
} from '@fitlog/domain';
import type { LoggedMeal } from './logged-portion';

export interface Profile {
  id: string;
  displayName: string;
  timezone: string;
  locale: 'en' | 'hi';
  weightUnit: 'kg' | 'lb';
  lengthUnit: 'cm' | 'in';
  weeklyGoal: number;
}
export interface MemberData {
  exercises: Exercise[];
  programmes: Programme[];
  sessions: WorkoutSession[];
  foods: Food[];
  meals: LoggedMeal[];
  targets: NutritionTarget[];
  body: BodyEntry[];
  goals: Goal[];
  occurrences: Occurrence[];
  recipes: Recipe[];
  favourites: FoodFavourite[];
}
export const emptyMemberData = (): MemberData => ({
  exercises: [],
  programmes: [],
  sessions: [],
  foods: [],
  meals: [],
  targets: [],
  body: [],
  goals: [],
  occurrences: [],
  recipes: [],
  favourites: [],
});
export interface LocalCache {
  read(): Promise<{
    data: MemberData;
    operations: Operation[];
    drafts: Record<string, unknown>;
  } | null>;
  write(data: MemberData, operations: Operation[], drafts: Record<string, unknown>): Promise<void>;
  close(): Promise<void>;
  /** Removes everything this cache holds for the account, the parked work included: the account is erased. */
  clear(): Promise<void>;
  /**
   * The server refused the account (D17): clears the member data and sets the work not yet sent aside (the operations, and
   * the queued gym payments, visit marks and check-ins), still inside the account's own encrypted store, where `read()` never
   * looks. Returns how many were parked.
   */
  park(): Promise<number>;
  /** The same account was admitted again: the parked work returns to its queues, once. Returns how many came back. */
  restoreParked(): Promise<number>;
}
