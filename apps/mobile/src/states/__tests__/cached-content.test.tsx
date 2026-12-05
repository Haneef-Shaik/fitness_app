/** L-02a and PRD §19.3: valid cached content stays on screen with "Last updated" when a refresh fails or the phone is offline. */
import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { formatDateTime } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { CachedContent } from '../CachedContent';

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

const SAVED_AT = '2026-12-05T09:30:00Z';
const ZONE = 'Asia/Kolkata';
const stamp = formatDateTime(SAVED_AT, ZONE);

const rows = (
  <>
    <Text>Bench press 3 x 5</Text>
    <Text>Squat 3 x 5</Text>
  </>
);

describe('CachedContent', () => {
  it('shows only the content when nothing is wrong', async () => {
    await renderKit(
      <CachedContent staleReason={null} lastUpdated={SAVED_AT} timeZone={ZONE}>
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('Bench press 3 x 5')).toBeOnTheScreen();
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
    expect(screen.queryByText(/Last updated/)).toBeNull();
  });

  it.each(schemes)(
    'keeps the saved rows and says when they were last updated, offline, in %s',
    async (scheme) => {
      await renderKit(
        <CachedContent staleReason="offline" lastUpdated={SAVED_AT} timeZone={ZONE}>
          {rows}
        </CachedContent>,
        { scheme },
      );
      expect(screen.getByText('Bench press 3 x 5')).toBeOnTheScreen();
      expect(screen.getByText('Squat 3 x 5')).toBeOnTheScreen();
      expect(screen.getByText('You are offline')).toBeOnTheScreen();
      expect(screen.getByText(`Showing saved data. Last updated ${stamp}.`)).toBeOnTheScreen();
    },
  );

  it('keeps the saved rows after a failed refresh, and offers a retry', async () => {
    const retry = jest.fn();
    await renderKit(
      <CachedContent staleReason="error" lastUpdated={SAVED_AT} timeZone={ZONE} onRetry={retry}>
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('Bench press 3 x 5')).toBeOnTheScreen();
    expect(screen.getByText('Couldn’t refresh')).toBeOnTheScreen();
    expect(screen.getByText(`Showing saved data. Last updated ${stamp}.`)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('never claims a time it does not have', async () => {
    await renderKit(
      <CachedContent staleReason="offline" lastUpdated={null} timeZone={ZONE}>
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('Showing saved data.')).toBeOnTheScreen();
    expect(screen.queryByText(/Last updated/)).toBeNull();
  });

  it('keeps the rows beside a refresh bar and never swaps them for a spinner', async () => {
    await renderKit(
      <CachedContent staleReason={null} lastUpdated={SAVED_AT} timeZone={ZONE} refreshing>
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('Bench press 3 x 5')).toBeOnTheScreen();
    expect(screen.getByText('Squat 3 x 5')).toBeOnTheScreen();
    const bar = screen.getByRole('progressbar', { name: 'Refreshing' });
    expect(bar).toBeBusy();
  });

  it('keeps the rows while it refreshes after a failure', async () => {
    await renderKit(
      <CachedContent staleReason="error" lastUpdated={SAVED_AT} timeZone={ZONE} refreshing>
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('Bench press 3 x 5')).toBeOnTheScreen();
    expect(screen.getByRole('progressbar', { name: 'Refreshing' })).toBeBusy();
  });

  it('does not crash or print "Invalid Date" for a time it cannot read', async () => {
    await renderKit(
      <CachedContent staleReason="offline" lastUpdated="garbage" timeZone={ZONE}>
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('Showing saved data.')).toBeOnTheScreen();
    expect(screen.queryByText(/Invalid/)).toBeNull();
    expect(screen.getByText('Bench press 3 x 5')).toBeOnTheScreen();
  });

  it('does not crash for a time zone it cannot read', async () => {
    await renderKit(
      <CachedContent staleReason="offline" lastUpdated={SAVED_AT} timeZone="Mars/Olympus">
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('Showing saved data.')).toBeOnTheScreen();
  });

  it('shows the time on the account’s own day, a day apart in two zones', async () => {
    const lateUtc = '2026-12-05T20:00:00Z';
    const india = await renderKit(
      <CachedContent staleReason="offline" lastUpdated={lateUtc} timeZone="Asia/Kolkata">
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText(/Showing saved data\. Last updated .*6 Dec 2026/)).toBeOnTheScreen();
    india.unmount();
    await renderKit(
      <CachedContent staleReason="offline" lastUpdated={lateUtc} timeZone="America/Los_Angeles">
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText(/Showing saved data\. Last updated .*5 Dec 2026/)).toBeOnTheScreen();
  });

  it('offers no retry button when it is given no way to retry', async () => {
    await renderKit(
      <CachedContent staleReason="error" lastUpdated={SAVED_AT} timeZone={ZONE}>
        {rows}
      </CachedContent>,
    );
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the offline banner and a refresh bar together, with the rows', async () => {
    await renderKit(
      <CachedContent staleReason="offline" lastUpdated={SAVED_AT} timeZone={ZONE} refreshing>
        {rows}
      </CachedContent>,
    );
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
    expect(screen.getByRole('progressbar', { name: 'Refreshing' })).toBeBusy();
    expect(screen.getByText('Squat 3 x 5')).toBeOnTheScreen();
  });

  it('puts the banner above the rows', async () => {
    const view = await renderKit(
      <CachedContent staleReason="offline" lastUpdated={SAVED_AT} timeZone={ZONE}>
        {rows}
      </CachedContent>,
    );
    const text = JSON.stringify(view.toJSON());
    expect(text.indexOf('You are offline')).toBeLessThan(text.indexOf('Bench press 3 x 5'));
  });
});
