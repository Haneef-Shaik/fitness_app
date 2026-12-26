/** The Sync screen uses the shared sync centre and shows no raw server text (SC-7). */
import { fireEvent, screen } from '@testing-library/react-native';
import { SyncScreen } from '@/features/settings/SyncScreen';
import { renderKit, words } from '@/ui/__tests__/kit-harness';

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
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn() }),
}));

const sync = jest.fn(async () => {});
const mockMember = {
  operations: [
    {
      id: 'op-1',
      kind: 'set.commit',
      status: 'rejected',
      createdAt: '2026-12-05T04:00:00Z',
      error: 'new row violates row-level security policy for table "sets"',
    },
  ],
  syncing: false,
  offline: true,
  store: { sync },
  profile: { timezone: 'Asia/Kolkata' },
};
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

describe('SyncScreen', () => {
  it('shows the shared sync centre with no raw server text', async () => {
    await renderKit(<SyncScreen />);
    expect(screen.getByRole('header', { name: 'Saved changes' })).toBeOnTheScreen();
    expect(screen.getByText('Set')).toBeOnTheScreen();
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
    expect(words().join(' ')).not.toContain('row-level security');
  });

  it('syncs when the member asks', async () => {
    await renderKit(<SyncScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Upload now' }));
    expect(sync).toHaveBeenCalledTimes(1);
  });
});
