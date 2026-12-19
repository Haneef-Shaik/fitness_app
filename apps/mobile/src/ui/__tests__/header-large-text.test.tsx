import { screen } from '@testing-library/react-native';
import { Header } from '../Header';
import { flat, renderKit } from './kit-harness';

/**
 * QA-3, found on the OnePlus CPH2381 at 200% text: the Settings title was cut in the middle of the word ("Setti" and "ngs")
 * because the "Edit profile" action took the right half of the row. At large text the action goes under the title.
 */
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
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));

const row = () => flat(screen.getByTestId('header-row').props.style);
const title = () => flat(screen.getByRole('header', { name: 'Settings' }).props.style);

describe('the header row', () => {
  it('keeps the title and the action side by side at normal text', async () => {
    await renderKit(<Header title="Settings" action="Edit profile" onAction={() => {}} />);
    expect(row().flexDirection).toBe('row');
    // The title takes the room the action leaves, so a long title wraps instead of pushing the action off.
    expect(title().flex).toBe(1);
  });

  it.each([1.5, 2])(
    'puts the action under the title at %s x text, so the title is never split',
    async (fontScale) => {
      await renderKit(<Header title="Settings" action="Edit profile" onAction={() => {}} />, {
        fontScale,
      });
      expect(row().flexDirection).toBe('column');
      expect(row().alignItems).toBe('flex-start');
      // Stacked, the title has the whole row: no flex share to squeeze it.
      expect(title().flex).toBeUndefined();
      expect(screen.getByRole('button', { name: 'Edit profile' })).toBeVisible();
    },
  );
});
