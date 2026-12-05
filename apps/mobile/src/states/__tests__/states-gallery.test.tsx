/** The states gallery (SC-7): every system state with illustrative content, for the release-build captures. */
import { screen, waitFor } from '@testing-library/react-native';
import { t } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { StatesGallery } from '../StatesGallery';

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

describe('StatesGallery', () => {
  it.each(schemes)('shows every state named in docs/22 page 15 in %s', async (scheme) => {
    await renderKit(<StatesGallery />, { scheme });
    expect(screen.getByTestId('states-gallery')).toBeOnTheScreen();
    for (const heading of [
      'galleryEmpty',
      'galleryFilteredEmpty',
      'galleryLoading',
      'galleryOffline',
      'gallerySyncCentre',
      'galleryError',
      'galleryNotFound',
      'gallerySessionExpired',
      'galleryPrimerBefore',
      'galleryPrimerAfter',
      'galleryConflict',
      'galleryMaintenance',
    ] as const) {
      expect(screen.getByRole('header', { name: t(heading) })).toBeOnTheScreen();
    }
  });

  it('shows the permission primer before the system prompt, and the manual alternative after a denial', async () => {
    await renderKit(<StatesGallery />);
    await waitFor(() =>
      expect(screen.getByRole('header', { name: t('permNotificationsTitle') })).toBeOnTheScreen(),
    );
    await waitFor(() =>
      expect(screen.getByRole('header', { name: t('permCameraOffTitle') })).toBeOnTheScreen(),
    );
  });

  it('keeps cached rows visible beside the offline banner, with Last updated', async () => {
    await renderKit(<StatesGallery />);
    // The offline banner, the refresh-failed banner and the sync centre's offline banner.
    expect(screen.getAllByText(/Last updated/)).toHaveLength(3);
    // One row beside the offline banner and one beside the refresh-failed banner.
    expect(screen.getAllByText(t('galleryRowOne'))).toHaveLength(2);
  });
});
