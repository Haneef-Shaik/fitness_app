/**
 * Shared test setup for the G17.app screens. Importing this file FIRST in a test registers the native-module
 * mocks every screen needs (Reanimated, safe area, SVG, router, member store, drafts), and gives the test a
 * gym whose role it can change. It never mocks the screen under test or the permission matrix.
 */
import type { ReactElement } from 'react';
import { act } from '@testing-library/react-native';
import { setCurrentLocale } from '@/lib/i18n';
import type { StaffAction } from '@/shell/staff-actions';
import { renderKit } from '@/ui/__tests__/kit-harness';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-svg', () => {
  const Nothing = () => null;
  return {
    __esModule: true,
    default: Nothing,
    SvgXml: Nothing,
    Circle: Nothing,
    Line: Nothing,
    Path: Nothing,
  };
});
let mockUuidCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => {
    mockUuidCounter += 1;
    return `00000000-0000-4000-8000-${String(mockUuidCounter).padStart(12, '0')}`;
  },
}));
export const mockPush = jest.fn();
export const mockReplace = jest.fn();
export const mockRouteParams: Record<string, string> = {};
export const mockDismissTo = jest.fn();
/** The listeners a screen holding unsaved work put on leaving it, and what it let through. */
export const mockNavigation = {
  leaving: new Set<(event: unknown) => void>(),
  dispatch: jest.fn(),
  addListener(_name: string, listener: (event: unknown) => void) {
    mockNavigation.leaving.add(listener);
    return () => mockNavigation.leaving.delete(listener);
  },
};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
      back: jest.fn(),
      canGoBack: () => true,
      dismissTo: mockDismissTo,
    }),
    useNavigation: () => mockNavigation,
    useLocalSearchParams: () => mockRouteParams,
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
const EMPTY_SNAPSHOT = { drafts: {} };
/** The member store the mocked provider hands screens. A test replaces `store` with a real one when it needs the outbox or roster. */
export const memberState: { store: unknown; data?: unknown } = {
  store: {
    getSnapshot: () => EMPTY_SNAPSHOT,
    subscribe: () => () => undefined,
    saveDraft: async () => {},
    mutateDraft: async () => {},
  },
};
export const TEST_USER = '00000000-0000-4000-8000-0000000000aa';
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    store: mockMemberState().store,
    data: mockMemberState().data,
    profile: { id: '00000000-0000-4000-8000-0000000000aa', locale: 'en', timezone: 'Asia/Kolkata' },
  }),
}));
function mockMemberState() {
  return memberState;
}
function mockRefilled<T extends object>(held: T, filled: T, fresh: Partial<T>): T {
  return jest
    .requireActual<typeof import('@/data/draft-fields')>('@/data/draft-fields')
    .refilled(held, filled, fresh);
}
/** Set `kept` to a map for a test that opens a form again: drafts then outlive the screen, as they do on a phone. */
export const mockDrafts: { kept: Map<string, unknown> | null } = { kept: null };
jest.mock('@/data/useDraft', () => {
  const { useState: useDraftState } = jest.requireActual<typeof import('react')>('react');
  return {
    useDraft: <T,>(key: string, initial: T) => {
      const [value, set] = useDraftState<T>(() => (mockDrafts.kept?.get(key) as T) ?? initial);
      const [filled, setFilled] = useDraftState<T>(initial);
      mockDrafts.kept?.set(key, value);
      return {
        value,
        setValue: (update: (d: T) => T) => set(update),
        refill: (fresh: Partial<T>) => {
          set((held) => mockRefilled(held as object, filled as object, fresh) as T);
          setFilled((was) => ({ ...was, ...fresh }));
        },
        clear: jest.fn(async () => {}),
        resume: jest.fn(),
      };
    },
  };
});

export const GYM_ID = '11111111-1111-4111-8111-111111111111';
export const MEMBER_ID = '33333333-3333-4333-8333-333333333333';
export const PLAN = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Monthly',
  code: 'MON',
  fee_paise: 150000,
  duration_value: 1,
  duration_unit: 'months',
  freeze_days: 7,
  version: 1,
  archived: false,
};

/** The gym read again. A test rejects it for a phone that lost its connection. */
export const mockRefreshGym = jest.fn(async () => undefined);
/** The role the mocked gym holds in the current test. Change it with `setRole`. */
export const gymState = { role: 'owner' as 'owner' | 'manager' | 'front_desk' | 'member' };
export const setRole = (role: typeof gymState.role) => {
  gymState.role = role;
};
jest.mock('../../GymProvider', () => ({
  useGym: () => ({
    gym: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Iron Works',
      timezone: 'Asia/Kolkata',
      code: 'IW',
      revision: 7,
      coverage_mode: 'partial',
      opening_days: [1, 2, 3, 4, 5, 6],
    },
    plans: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        name: 'Monthly',
        code: 'MON',
        fee_paise: 150000,
        duration_value: 1,
        duration_unit: 'months',
        freeze_days: 7,
        version: 1,
        archived: false,
      },
    ],
    role: mockGymState().role,
    can: (action: StaffAction) =>
      jest
        .requireActual<typeof import('@/shell/staff-actions')>('@/shell/staff-actions')
        .canDo(mockGymState().role, action),
    refresh: mockRefreshGym,
  }),
}));
function mockGymState() {
  return gymState;
}

export async function show(
  element: ReactElement,
  options: { scheme?: 'dark' | 'light'; locale?: 'en' | 'hi' } = {},
) {
  setCurrentLocale(options.locale ?? 'en');
  const view = await renderKit(element, { scheme: options.scheme ?? 'dark' });
  await act(async () => {});
  return view;
}

export function resetScreenState() {
  setCurrentLocale('en');
  gymState.role = 'owner';
  mockDrafts.kept = null;
  for (const key of Object.keys(mockRouteParams)) delete mockRouteParams[key];
  mockPush.mockReset();
  mockRefreshGym.mockReset().mockResolvedValue(undefined);
  mockReplace.mockReset();
  mockDismissTo.mockReset();
  mockNavigation.leaving.clear();
  mockNavigation.dispatch.mockReset();
}
