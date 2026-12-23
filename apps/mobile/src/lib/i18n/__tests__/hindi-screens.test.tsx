/**
 * G14.app's migrated screens in Hindi (review M1 and M2):
 *   - every piece of Devanagari is drawn in a Devanagari font (never the Latin number face);
 *   - a phrase that holds numbers comes from one catalog entry, so Hindi word order is a translation
 *     choice, not code.
 */
import { fireEvent, render, screen, type RenderResult } from '@testing-library/react-native';
import { StyleSheet, type TextStyle } from 'react-native';
import { localDateAt, type BodyEntry } from '@fitlog/domain';
import { emptyMemberData, type MemberData, type Profile } from '@/data/types';
import { ProgressScreen } from '@/features/progress/ProgressScreen';
import { TodayScreen } from '@/features/today/TodayScreen';
import { formatNumber, setCurrentLocale, t, tf, unitLabel } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { hindiFonts } from '@/theme/tokens';

let mockMember:
  | {
      data: MemberData;
      profile: Profile;
      store: { startWorkout: jest.Mock };
      offline: boolean;
      operations: never[];
    }
  | undefined;

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => {
    if (!mockMember) throw new Error('Test member missing');
    return mockMember;
  },
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const DEVANAGARI = /\p{Script=Devanagari}/u;
const owner = '00000000-0000-4000-8000-000000000001';
const profile: Profile = {
  id: owner,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'hi',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 4,
};

function bodyEntry(localDate: string, weightKg: number): BodyEntry {
  return {
    id: '00000000-0000-4000-8000-000000000101',
    ownerId: owner,
    measuredAt: `${localDate}T03:00:00.000Z`,
    localDate,
    timezone: profile.timezone,
    weightKg,
    bodyFat: null,
    measurements: {},
    notes: '',
    deletedAt: null,
    revision: 1,
    source: null,
    externalId: null,
    sourceApp: null,
  };
}

interface HostNode {
  type: string;
  props: { style?: unknown };
  children: (HostNode | string)[] | null;
}

function textOf(node: HostNode): string {
  return (node.children ?? [])
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('');
}

/** Every host Text node with its full text and flattened style. */
function texts(result: RenderResult): { text: string; style: TextStyle }[] {
  const found: { text: string; style: TextStyle }[] = [];
  const walk = (node: HostNode | HostNode[] | string | null) => {
    if (!node || typeof node === 'string') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node.type === 'Text')
      found.push({
        text: textOf(node),
        style: StyleSheet.flatten(node.props.style as TextStyle) ?? {},
      });
    (node.children ?? []).forEach(walk);
  };
  walk(result.toJSON() as HostNode | HostNode[] | null);
  return found;
}

function devanagariInLatinFaces(result: RenderResult) {
  const devanagariFonts: readonly string[] = [hindiFonts.regular, hindiFonts.bold];
  return texts(result)
    .filter(({ text }) => DEVANAGARI.test(text))
    .filter(({ style }) => !devanagariFonts.includes(String(style.fontFamily)))
    .map(({ text, style }) => `${text} (${String(style.fontFamily)})`);
}

async function renderInHindi(element: React.ReactElement) {
  setCurrentLocale('hi');
  const themeStore = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themeStore.hydrate();
  return render(<ThemeProvider store={themeStore}>{element}</ThemeProvider>);
}

beforeEach(() => {
  const today = localDateAt(new Date(), profile.timezone);
  mockMember = {
    data: { ...emptyMemberData(), body: [bodyEntry(today, 82.5)] },
    profile,
    store: { startWorkout: jest.fn() },
    offline: false,
    operations: [],
  };
});
afterEach(() => {
  setCurrentLocale(undefined);
  mockMember = undefined;
});

describe('migrated screens in Hindi', () => {
  it('Today shows the weekly count as one catalog phrase and draws Devanagari in a Devanagari font', async () => {
    const result = await renderInHindi(<TodayScreen />);
    expect(
      screen.getByText(tf('weekProgress', { done: formatNumber(0), goal: formatNumber(4) }, 'hi')),
    ).toBeTruthy();
    expect(devanagariInLatinFaces(result)).toEqual([]);
  });

  it('Progress shows body weight as a number with its Hindi unit in a Devanagari font', async () => {
    const result = await renderInHindi(<ProgressScreen />);
    fireEvent.press(screen.getByText(t('body', 'hi')));
    expect(screen.getAllByText(formatNumber(82.5, {}, 'hi')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(unitLabel('kg', 'hi')).length).toBeGreaterThan(0);
    expect(devanagariInLatinFaces(result)).toEqual([]);
  });

  it('keeps both numbers in the weekly phrase in both languages', () => {
    for (const locale of ['en', 'hi'] as const) {
      const phrase = tf('weekProgress', { done: '3', goal: '4' }, locale);
      expect(phrase).toContain('3');
      expect(phrase).toContain('4');
    }
  });
});
