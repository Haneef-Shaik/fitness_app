import { z } from 'zod';
import type { Profile } from './types';

const shape = z.object({
  id: z.string(),
  displayName: z.string(),
  timezone: z.string(),
  locale: z.enum(['en', 'hi']),
  weightUnit: z.enum(['kg', 'lb']),
  lengthUnit: z.enum(['cm', 'in']),
  weeklyGoal: z.number(),
});

/**
 * The profile saved on this phone, when a workspace may open on it: this account's, and of the shape the app reads today (a copy
 * left by an older build is not). It opens the workspace before the server is asked (G19.cold, NF-03), and also with the backend
 * down (AC32 member part, PRD 20.1); the server's answer then replaces it, and a refusal closes the workspace (D17).
 */
export function usableProfile(userId: string, saved: unknown): Profile | undefined {
  const parsed = shape.safeParse(saved);
  return parsed.success && parsed.data.id === userId ? (saved as Profile) : undefined;
}
