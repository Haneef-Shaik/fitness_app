/**
 * Test setup for the G22.app screens. Import this FIRST. It mocks the native modules, the gym the screens read, and a fake
 * `requireBackend` whose answers have the shapes G22.api was proved to give; it never mocks the data module or the screens.
 * The SVG mock keeps the card's words, so the exported picture can be read back (box 2).
 */
import type { ReactElement, ReactNode } from 'react';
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
export const svgState = { exportable: true };
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const words = (node: unknown): string[] => {
    if (typeof node === 'string' || typeof node === 'number') return [String(node)];
    if (Array.isArray(node)) return node.flatMap(words);
    if (node && typeof node === 'object' && 'props' in node) {
      const { children } = (node as { props: { children?: unknown } }).props;
      return words(children);
    }
    return [];
  };
  const Svg = React.forwardRef((props: { children?: ReactNode; testID?: string }, ref) => {
    React.useImperativeHandle(ref, () =>
      mockSvgState().exportable
        ? {
            // The "picture" is the words drawn on it, so a test reads exactly what would be shared.
            toDataURL: (done: (base64: string) => void) =>
              done(Buffer.from(words(props.children).join('|'), 'utf8').toString('base64')),
          }
        : {},
    );
    return React.createElement(View, { testID: props.testID }, props.children);
  });
  Svg.displayName = 'Svg';
  const Nothing = () => null;
  const Box = ({ fill }: { fill?: string }) =>
    React.createElement(View, { testID: 'card-fill', style: { backgroundColor: fill } });
  const Words = ({ children }: { children?: ReactNode }) =>
    React.createElement(Text, null, children);
  return {
    __esModule: true,
    default: Svg,
    Svg,
    Text: Words,
    SvgXml: Nothing,
    Circle: Nothing,
    Line: Nothing,
    Path: Nothing,
    Rect: Box,
  };
});
function mockSvgState() {
  return svgState;
}

export const written: { uri: string; content: string; encoding: string | undefined }[] = [];
export const removed: string[] = [];
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    exists = false;
    constructor(folder: unknown, name?: string) {
      this.uri = name ? `file:///cache/${name}` : String(folder);
    }
    create() {}
    write(content: string, options?: { encoding?: string }) {
      mockWritten().push({ uri: this.uri, content, encoding: options?.encoding });
      this.exists = true;
    }
    delete() {
      mockRemoved().push(this.uri);
    }
  }
  return { File, Paths: { cache: 'file:///cache' } };
});
function mockWritten() {
  return written;
}
function mockRemoved() {
  return removed;
}
export const mockShareAsync = jest.fn(async (..._args: unknown[]) => {});
export const sharing = { available: true };
jest.mock('expo-sharing', () => ({
  isAvailableAsync: async () => mockSharing().available,
  shareAsync: (...args: unknown[]) => mockShareProxy(...args),
}));
function mockSharing() {
  return sharing;
}
function mockShareProxy(...args: unknown[]) {
  return mockShareAsync(...args);
}

let mockUuidCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => {
    mockUuidCounter += 1;
    return `00000000-0000-4000-8000-${String(mockUuidCounter).padStart(12, '0')}`;
  },
}));
export const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: mockPushProxy(),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    }),
    useLocalSearchParams: () => ({ gymId: '11111111-1111-4111-8111-111111111111' }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
function mockPushProxy() {
  return mockPush;
}

export const GYM_ID = '11111111-1111-4111-8111-111111111111';
export const gymState = {
  role: 'member' as 'owner' | 'manager' | 'front_desk' | 'member',
  name: 'Iron Works',
};
jest.mock('@/features/gym/GymProvider', () => ({
  useGym: () => ({
    gym: {
      id: '11111111-1111-4111-8111-111111111111',
      name: mockGymState().name,
      timezone: 'Asia/Kolkata',
    },
    plans: [],
    role: mockGymState().role,
    can: (action: StaffAction) =>
      jest
        .requireActual<typeof import('@/shell/staff-actions')>('@/shell/staff-actions')
        .canDo(mockGymState().role, action),
    refresh: jest.fn(),
  }),
}));
function mockGymState() {
  return gymState;
}
export const account = { displayName: 'Asha Verma' };
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    profile: { id: '00000000-0000-4000-8000-0000000000aa', displayName: mockAccount().displayName },
  }),
}));
function mockAccount() {
  return account;
}

export const mockRpc = jest.fn();
/** What a direct staff read of the register (`gym_members`) answers with. */
export const members = { rows: [] as { id: string; name: string; number: number }[] };
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (...args: unknown[]) => mockRpcProxy(...args),
    from: () => mockTable(),
  }),
}));
function mockRpcProxy(...args: unknown[]) {
  return mockRpc(...args);
}
function mockTable() {
  const answer = () => ({ data: members.rows, error: null, count: members.rows.length });
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'eq', 'order', 'range', 'or', 'in']) chain[step] = () => chain;
  chain.then = (done: (value: unknown) => unknown) => Promise.resolve(answer()).then(done);
  return chain;
}

type Answer = unknown | ((args: Record<string, unknown>) => unknown | Promise<unknown>);
/** Answers each RPC by name; a function answers from its arguments. An unexpected RPC fails the test. */
export function answer(table: Record<string, Answer>) {
  mockRpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (!(name in table)) throw new Error(`unexpected rpc ${name}`);
    const entry = table[name];
    const data = typeof entry === 'function' ? await entry(args) : entry;
    if (data && typeof data === 'object' && 'refused' in (data as object)) {
      const { refused } = data as { refused: object };
      return { data: null, error: refused, status: 400 };
    }
    return { data, error: null, status: 200 };
  });
}
/** Every command sent through one command RPC, in order. */
export const sent = (rpc: string) =>
  mockRpc.mock.calls
    .filter(([name]) => name === rpc)
    .map(([, args]) => (args as { p_command: Record<string, any> }).p_command);

export async function settle() {
  await act(async () => {});
}
export async function show(
  element: ReactElement,
  options: { scheme?: 'dark' | 'light'; locale?: 'en' | 'hi'; fontScale?: number } = {},
) {
  setCurrentLocale(options.locale ?? 'en');
  const view = await renderKit(element, {
    scheme: options.scheme ?? 'dark',
    fontScale: options.fontScale ?? 1,
  });
  await settle();
  await settle();
  return view;
}

export function reset() {
  setCurrentLocale('en');
  gymState.role = 'member';
  gymState.name = 'Iron Works';
  account.displayName = 'Asha Verma';
  svgState.exportable = true;
  sharing.available = true;
  members.rows = [];
  written.length = 0;
  removed.length = 0;
  mockUuidCounter = 0;
  mockRpc.mockReset();
  mockPush.mockReset();
  mockShareAsync.mockClear();
}
