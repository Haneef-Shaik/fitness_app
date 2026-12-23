import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import * as Linking from 'expo-linking';
import { ThemeProvider } from '@/theme';
import { WorkspaceReady } from '../WorkspaceReady';
import type { ShellValue } from '../ShellProvider';

// G19.cold: the navigator does not wait for the gym roles when the app was opened on the member's own gym screen and the links
// kept on this phone already admit it. Every other start waits as before, so a staff link keeps its nested route.

const GYM = '00000000-0000-4000-8000-000000000002';
const OTHER_GYM = '00000000-0000-4000-8000-000000000009';
const MEMBER = '00000000-0000-4000-8000-000000000033';
let mockShell: Partial<ShellValue>;
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('../ShellProvider', () => ({ useShell: () => mockShell }));
jest.mock('expo-linking', () => ({ getLinkingURL: jest.fn() }));
const url = jest.mocked(Linking.getLinkingURL);

const kept = new Map([[GYM, MEMBER]]);
beforeEach(() => {
  mockShell = {
    userId: '00000000-0000-4000-8000-000000000001',
    gyms: { status: 'loading' },
    cachedLinked: kept,
    gymPilotEnabled: true,
  };
});

const tree = () => (
  <ThemeProvider>
    <WorkspaceReady>
      <Text>navigator</Text>
    </WorkspaceReady>
  </ThemeProvider>
);
const view = () => render(tree());
const mounted = () => screen.queryByText('navigator') !== null;

it.each(['card', 'checkin', 'permissions'])(
  'mounts at once for a link to the member’s own %s screen that the kept links admit',
  (name) => {
    url.mockReturnValue(`fitlog://gym/${GYM}/${name}`);
    view();
    expect(mounted()).toBe(true);
  },
);

it.each([
  ['a staff screen', `fitlog://gym/${GYM}/dues`],
  ['a gym the phone keeps no link to', `fitlog://gym/${OTHER_GYM}/card`],
  ['the launcher, with no link', null],
  ['a personal screen', 'fitlog://today'],
])('waits for the roles on %s', (_name, link) => {
  url.mockReturnValue(link);
  view();
  expect(mounted()).toBe(false);
});

it('waits when this phone keeps no links', () => {
  mockShell = { ...mockShell, cachedLinked: null };
  url.mockReturnValue(`fitlog://gym/${GYM}/card`);
  view();
  expect(mounted()).toBe(false);
});

it('stays mounted when the kept links are withdrawn while the answer is still coming', () => {
  url.mockReturnValue(`fitlog://gym/${GYM}/card`);
  const shown = view();
  mockShell = { ...mockShell, cachedLinked: null };
  shown.rerender(tree());
  expect(mounted()).toBe(true);
});
