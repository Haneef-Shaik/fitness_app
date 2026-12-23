/** SC-6 K-07b: after a deletion request this phone forgets the account; every part is tried and a failure is reported. */
import { widgetPublisher } from '@/features/widgets/publish';
import { forgetAccountOnDevice, type ForgetDeps } from '../account-device';

jest.mock('@/features/widgets/publish', () => ({ widgetPublisher: { clear: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const USER = '00000000-0000-4000-8000-000000000001';

function deps(over: Partial<ForgetDeps> = {}): ForgetDeps {
  return {
    clearEligibilityDraft: jest.fn(async () => {}),
    clearFirstRun: jest.fn(async () => {}),
    cancelReminders: jest.fn(async () => {}),
    clearExportFiles: jest.fn(async () => {}),
    clearWidgets: jest.fn(async () => {}),
    clearHealthSettings: jest.fn(async () => {}),
    ...over,
  };
}

describe('forgetAccountOnDevice', () => {
  it('clears the eligibility draft (it holds a date of birth), the first-run position, the reminders, any export zip and the widgets', async () => {
    const d = deps();
    await forgetAccountOnDevice(USER, d);
    expect(d.clearEligibilityDraft).toHaveBeenCalledWith(USER);
    expect(d.clearFirstRun).toHaveBeenCalledWith(USER);
    expect(d.cancelReminders).toHaveBeenCalledTimes(1);
    expect(d.clearExportFiles).toHaveBeenCalledTimes(1);
    // AP-8: the home-screen widgets hold the day's figures.
    expect(d.clearWidgets).toHaveBeenCalledTimes(1);
    expect(d.clearHealthSettings).toHaveBeenCalledWith(USER);
  });

  it('tries every part when one fails, then reports the failure', async () => {
    const d = deps({
      clearFirstRun: jest.fn(async () => {
        throw new Error('storage');
      }),
    });
    await expect(forgetAccountOnDevice(USER, d)).rejects.toThrow('storage');
    expect(d.clearEligibilityDraft).toHaveBeenCalledWith(USER);
    expect(d.cancelReminders).toHaveBeenCalledTimes(1);
    expect(d.clearExportFiles).toHaveBeenCalledTimes(1);
    expect(d.clearWidgets).toHaveBeenCalledTimes(1);
  });
});

describe('the default dependencies', () => {
  it('clear the real widgets and report when that fails', async () => {
    jest.mocked(widgetPublisher.clear).mockRejectedValue(new Error('widgets'));
    await expect(forgetAccountOnDevice(USER)).rejects.toThrow();
    expect(widgetPublisher.clear).toHaveBeenCalledTimes(1);
  });
});
