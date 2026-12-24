import { captureScreen } from 'react-native-view-shot';
import { captureScreenshot } from '../capture.native';
import { captureScreenshot as captureOnWeb } from '../capture.web';

jest.mock('react-native-view-shot', () => ({ captureScreen: jest.fn() }));

describe('captureScreenshot', () => {
  it('returns the picture as one line of base64', async () => {
    jest.mocked(captureScreen).mockResolvedValue('/9j/\nAAAA\n');
    expect(await captureScreenshot()).toBe('/9j/AAAA');
  });

  it('returns null, never an error, when the phone gives no picture', async () => {
    jest.mocked(captureScreen).mockRejectedValue(new Error('no window'));
    expect(await captureScreenshot()).toBeNull();
  });

  it('has no picture in a browser', async () => {
    expect(await captureOnWeb()).toBeNull();
  });
});
