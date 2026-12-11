/** Shared fixtures for the SC-6 settings screen tests. */
import type { Profile } from '@/data/types';

export const OWNER = '00000000-0000-4000-8000-0000000000aa';
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function profileFixture(over: Partial<Profile> = {}): Profile {
  return {
    id: OWNER,
    displayName: 'Asha Rao',
    timezone: 'Asia/Kolkata',
    locale: 'en',
    weightUnit: 'kg',
    lengthUnit: 'cm',
    weeklyGoal: 3,
    ...over,
  };
}

export function memberFixture(
  over: {
    profile?: Partial<Profile>;
    sessions?: { status: 'in_progress' | 'completed' | 'discarded'; deletedAt: string | null }[];
    operations?: { status: string }[];
    offline?: boolean;
  } = {},
) {
  const profile = profileFixture(over.profile);
  return {
    profile,
    data: { sessions: over.sessions ?? [] },
    offline: over.offline ?? false,
    syncing: false,
    drafts: {},
    operations: over.operations ?? [],
    store: {
      profile,
      updateProfile: jest.fn(async () => {}),
      sync: jest.fn(async () => {}),
      clear: jest.fn(async () => {}),
      onlineWrite: jest.fn(async (work: () => Promise<void>) => work()),
      saveDraft: jest.fn(async () => {}),
    },
  };
}

