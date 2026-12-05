/**
 * `accessibilityLiveRegion` is Android only, and the `alert` role announces nothing on iOS. So an urgent
 * banner or an error panel also speaks through VoiceOver's announcement API, once, when it appears.
 */
import { AccessibilityInfo, Platform } from 'react-native';
import { Banner } from '../Banner';
import { StatePanel } from '../StatePanel';
import { renderKit } from './kit-harness';

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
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

const announce = jest
  .spyOn(AccessibilityInfo, 'announceForAccessibility')
  .mockImplementation(() => {});

afterEach(() => announce.mockClear());

describe('announcements on iOS', () => {
  it.each(['error', 'warning'] as const)(
    'speaks an %s banner, title then message, once',
    async (kind) => {
      await renderKit(<Banner kind={kind} title="Couldn’t sync" message="Sets are safe." />);
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith('Couldn’t sync. Sets are safe.');
    },
  );

  it.each(['info', 'success', 'offline'] as const)('stays quiet for a %s banner', async (kind) => {
    await renderKit(<Banner kind={kind} message="Saved" />);
    expect(announce).not.toHaveBeenCalled();
  });

  it('speaks an error panel, and no other panel', async () => {
    const view = await renderKit(
      <StatePanel kind="error" title="Couldn’t load" body="Check your connection." />,
    );
    expect(announce).toHaveBeenCalledWith('Couldn’t load. Check your connection.');
    announce.mockClear();
    view.unmount();
    await renderKit(<StatePanel kind="empty" title="Empty" body="Nothing here." />);
    expect(announce).not.toHaveBeenCalled();
  });
});

describe('announcements on Android', () => {
  it('leave speaking to the live region, so nothing is said twice', async () => {
    const restore = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      await renderKit(<Banner kind="error" message="Couldn’t sync" />);
      await renderKit(<StatePanel kind="error" title="Couldn’t load" />);
      expect(announce).not.toHaveBeenCalled();
    } finally {
      restore.restore();
    }
  });
});
