/** Shared fixtures for the SC-6 settings screen tests. */
import { screen } from '@testing-library/react-native';
import type { Profile } from '@/data/types';

/**
 * PRD 19.3: a failure names a support reference (FL- and 8 hex digits) the member can quote, and never the error
 * itself. `hidden` lists words from the error that must not reach the screen.
 */
export function expectSupportReference(...hidden: RegExp[]) {
  expect(screen.getByText(/^Support reference: FL-[0-9A-F]{8}$/)).toBeOnTheScreen();
  for (const words of hidden) expect(screen.queryByText(words)).toBeNull();
}

export const expectNoSupportReference = () =>
  expect(screen.queryByText(/Support reference/)).toBeNull();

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
