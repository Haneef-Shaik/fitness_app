import { StyleSheet } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { GYM_ID, mockPush, mockRefreshGym, resetScreenState, setRole, show } from './harness';
import * as api from '@/data/gym-register-api';
import { t, tf } from '@/lib/i18n';
import { CoverageScreen } from '../CoverageScreen';
import { ExportScreen } from '../ExportScreen';
import { ReportsScreen } from '../ReportsScreen';

// Reports, the export and the two answers about visits and opening days.
jest.mock('@/data/gym-register-api', () => ({
  adminCommand: jest.fn(),
  listExports: jest.fn(),
  getExport: jest.fn(),
  exportFile: jest.fn(),
  lifecycleCommand: jest.fn(),
  offboardPreview: jest.fn(),
}));
jest.mock('../../dashboard', () => ({
  useDashboard: () => ({
    data: {
      date: '2026-12-06',
      visitsToday: 7,
      activeMembers: 41,
      money: { totalDue: 250000, collections: 123456700, recentPayments: [] },
    },
    failure: null,
    reload: jest.fn(),
  }),
}));

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });
beforeEach(resetScreenState);

describe('O-17 reports', () => {
  test('shows members, visits, collections and open dues, and says when visits may be missing', async () => {
    await show(<ReportsScreen />);
    expect(screen.getByText('41')).toBeOnTheScreen();
    expect(screen.getByText('₹12,34,567')).toBeOnTheScreen();
    expect(screen.getByText('₹2,500')).toBeOnTheScreen();
    // A fact, never the answer to a question that is not on this screen.
    expect(screen.getByText(t('ownReportVisitsPartial'))).toBeOnTheScreen();
    expect(screen.queryByText(t('ownCoveragePartial'))).toBeNull();
  });

  test('the tiles share one width, so the two columns line up', async () => {
    await show(<ReportsScreen />);
    const visits = screen.getByRole('button', { name: `${t('ownReportVisits')}, 7` });
    const dues = screen.getByRole('button', { name: `${t('ownReportOpenDues')}, ₹2,500` });
    const width = (tile: typeof dues) => StyleSheet.flatten(tile.props.style).flexBasis;
    expect(width(visits)).toBe('40%');
    expect(width(dues)).toBe('40%');
    // A long amount still takes a line of its own instead of breaking in two.
    const total = screen.getByLabelText(`${t('ownCollectedAllTime')}, ₹12,34,567`);
    expect(StyleSheet.flatten(total.props.style).flexBasis).toBe('100%');
  });

  test('a total opens the list behind it', async () => {
    await show(<ReportsScreen />);
    fireEvent.press(screen.getByRole('button', { name: `${t('ownReportOpenDues')}, ₹2,500` }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/dues',
      params: { gymId: GYM_ID },
    });
  });

  test('the export shortcut is the owner’s only', async () => {
    await show(<ReportsScreen />);
    expect(screen.getByText(t('ownMoreExport'))).toBeOnTheScreen();
  });

  test('a manager is not offered the export shortcut', async () => {
    setRole('manager');
    await show(<ReportsScreen />);
    expect(screen.queryByText(t('ownMoreExport'))).toBeNull();
  });
});

describe('O-19 export', () => {
  test('lists exports, requests one, and shows what offboarding would affect', async () => {
    jest.mocked(api.listExports).mockResolvedValue([] as never);
    jest
      .mocked(api.offboardPreview)
      .mockResolvedValue({ members: 41, receipts: 90, totalDuePaise: 250000 } as never);
    jest.mocked(api.lifecycleCommand).mockResolvedValue({});
    await show(<ExportScreen />);
    expect(screen.getByText(t('ownExportEmpty'))).toBeOnTheScreen();
    expect(screen.getByText(/₹1,500 is written as 150000/)).toBeOnTheScreen();
    expect(
      screen.getByText(tf('ownExportImpact', { members: 41, receipts: 90, due: '₹2,500' })),
    ).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownExportRequest')));
    });
    expect(api.lifecycleCommand).toHaveBeenCalledWith(GYM_ID, 'export.request', {});
    expect(screen.getByText(t('ownExportRequested'))).toBeOnTheScreen();
  });
});

describe('O-20 coverage', () => {
  test('asks about visits, not about the member list, and shows the question with its answers', async () => {
    await show(<CoverageScreen />);
    expect(screen.getByText(t('ownCoverageQuestion'))).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: t('ownCoveragePartial') })).toBeChecked();
    expect(screen.getByRole('radio', { name: t('ownCoverageComplete') })).not.toBeChecked();
    expect(screen.queryByText(/member list/i)).toBeNull();
  });

  test('saves the coverage and opening days against the gym revision', async () => {
    jest.mocked(api.adminCommand).mockResolvedValue({});
    await show(<CoverageScreen />);
    fireEvent.press(screen.getByText(t('ownCoverageComplete')));
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownCoverageSave')));
    });
    expect(api.adminCommand).toHaveBeenCalledWith(GYM_ID, 'gym.update', {
      expectedRevision: 7,
      coverageMode: 'complete',
      openingDays: [1, 2, 3, 4, 5, 6],
    });
  });

  test('is still saved when the gym cannot be read again after it', async () => {
    jest.mocked(api.adminCommand).mockResolvedValue({});
    mockRefreshGym.mockRejectedValue(new TypeError('Network request failed'));
    await show(<CoverageScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownCoverageSave')));
    });
    expect(screen.getByText(t('ownCoverageSaved'))).toBeOnTheScreen();
  });

  test('reads the gym again when it was changed on another phone', async () => {
    jest.mocked(api.adminCommand).mockRejectedValue(coded('PT409', 'Gym changed'));
    await show(<CoverageScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownCoverageSave')));
    });
    expect(mockRefreshGym).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('deskChangedUpdated'))).toBeOnTheScreen();
  });
});
