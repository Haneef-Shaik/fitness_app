/** K-03 units and language: each choice saved as it is made, the language switches at once, and a new time zone moves reminders. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getCurrentLocale, setCurrentLocale } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { UnitsLanguageScreen } from '../UnitsLanguageScreen';
import {
  expectNoSupportReference,
  expectSupportReference,
  memberFixture,
} from './settings-fixtures';

jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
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
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
}));
const mockSave = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  savePreferences: (...args: unknown[]) => mockSave(...args),
}));
const mockResync = jest.fn();
jest.mock('../reminder-sync', () => ({
  resyncReminders: (...args: unknown[]) => mockResync(...args),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
  mockSave.mockReset();
  mockResync.mockReset().mockResolvedValue(undefined);
  setCurrentLocale('en');
});
afterAll(() => setCurrentLocale('en'));

const pick = (name: string) =>
  act(async () => fireEvent.press(screen.getByRole('radio', { name })));
const zoneField = () => screen.getByLabelText('Time zone');
const typeZone = (zone: string) => act(async () => fireEvent.changeText(zoneField(), zone));
const leaveZone = () => act(async () => fireEvent(zoneField(), 'blur'));
const enterZone = async (zone: string) => {
  await typeZone(zone);
  await leaveZone();
};

describe('UnitsLanguageScreen (K-03)', () => {
  it('starts from the profile', async () => {
    await renderKit(<UnitsLanguageScreen />);
    expect(screen.getByRole('radio', { name: 'kg' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'cm' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'English' })).toBeChecked();
    expect(screen.getByLabelText('Time zone').props.value).toBe('Asia/Kolkata');
  });

  it('saves a choice at once, only that one, then updates this phone', async () => {
    mockSave.mockResolvedValue({});
    await renderKit(<UnitsLanguageScreen />);
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    await pick('lb');
    expect(mockSave).toHaveBeenLastCalledWith({ weightUnit: 'lb' });
    expect(mockMember.store.updateProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: mockMember.profile.id, weightUnit: 'lb', lengthUnit: 'cm' }),
    );
    expect(screen.getByText('Saved.')).toBeOnTheScreen();
    expect(mockResync).not.toHaveBeenCalled();
  });

  it('switches the language once it is saved', async () => {
    mockSave.mockResolvedValue({});
    await renderKit(<UnitsLanguageScreen />);
    await pick('हिन्दी');
    expect(mockSave).toHaveBeenLastCalledWith({ locale: 'hi' });
    expect(getCurrentLocale()).toBe('hi');
  });

  it('sends nothing for the choice that is already made', async () => {
    await renderKit(<UnitsLanguageScreen />);
    await pick('kg');
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('keeps every choice of a quick run of taps', async () => {
    mockSave.mockResolvedValue({});
    await renderKit(<UnitsLanguageScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('radio', { name: 'lb' }));
      fireEvent.press(screen.getByRole('radio', { name: 'in' }));
    });
    expect(mockMember.store.updateProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ weightUnit: 'lb', lengthUnit: 'in' }),
    );
  });

  it('a new time zone re-plans the workout reminders in that zone', async () => {
    mockSave.mockResolvedValueOnce({});
    await renderKit(<UnitsLanguageScreen />);
    await enterZone('Europe/London');
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ timezone: 'Europe/London' }));
    expect(mockResync).toHaveBeenCalledWith('Europe/London');
    expect(screen.getByText('Saved.')).toBeOnTheScreen();
  });

  it('a reminder failure does not undo the saved preferences', async () => {
    mockSave.mockResolvedValueOnce({});
    mockResync.mockRejectedValueOnce(new Error('notifications unavailable'));
    await renderKit(<UnitsLanguageScreen />);
    await enterZone('Europe/London');
    expect(mockMember.store.updateProfile).toHaveBeenCalled();
    expect(screen.getByText('Saved.')).toBeOnTheScreen();
  });

  it('waits for the whole name: a zone that starts like a longer one is not saved on the way', async () => {
    mockSave.mockResolvedValue({});
    await renderKit(<UnitsLanguageScreen />);
    await typeZone('Etc/GMT+1');
    await typeZone('Etc/GMT+10');
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => fireEvent(zoneField(), 'submitEditing'));
    await leaveZone();
    expect(mockSave.mock.calls).toEqual([[{ timezone: 'Etc/GMT+10' }]]);
  });

  it('corrects the case of a name, and keeps the name that was typed', async () => {
    mockMember = memberFixture({ profile: { timezone: 'Europe/London' } });
    mockSave.mockResolvedValue({});
    await renderKit(<UnitsLanguageScreen />);
    await enterZone(' asia/KOLKATA ');
    expect(mockSave.mock.calls).toEqual([[{ timezone: 'Asia/Kolkata' }]]);
  });

  it('keeps a typed zone when the screen is left without leaving the field first', async () => {
    mockSave.mockResolvedValue({});
    const view = await renderKit(<UnitsLanguageScreen />);
    await typeZone('Europe/London');
    await act(async () => view.unmount());
    expect(mockSave.mock.calls).toEqual([[{ timezone: 'Europe/London' }]]);
  });

  it('sends nothing on leaving with a name that is not a zone, or once it was saved', async () => {
    mockSave.mockResolvedValue({});
    const first = await renderKit(<UnitsLanguageScreen />);
    await typeZone('Mars/Olympus');
    await act(async () => first.unmount());
    expect(mockSave).not.toHaveBeenCalled();
    const second = await renderKit(<UnitsLanguageScreen />);
    await enterZone('Europe/London');
    await act(async () => second.unmount());
    expect(mockSave).toHaveBeenCalledTimes(1);
  });

  it('keeps the typed name with the error when the server does not know the zone', async () => {
    mockSave.mockRejectedValueOnce(new SettingsFailure('invalid')).mockResolvedValue({});
    await renderKit(<UnitsLanguageScreen />);
    await enterZone('Asia/Dubai');
    expect(zoneField().props.value).toBe('Asia/Dubai');
    expect(screen.getByText('Enter a time zone like Asia/Kolkata.')).toBeOnTheScreen();
    await enterZone('Europe/London');
    expect(mockSave).toHaveBeenLastCalledWith({ timezone: 'Europe/London' });
    expect(screen.queryByText('Enter a time zone like Asia/Kolkata.')).toBeNull();
  });

  it('refuses an unknown time zone before anything is sent', async () => {
    await renderKit(<UnitsLanguageScreen />);
    await enterZone('Mars/Olympus');
    expect(screen.getByLabelText('Time zone').props.value).toBe('Mars/Olympus');
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a time zone like Asia/Kolkata.')).toBeOnTheScreen();
  });

  it('offers this phone’s time zone when it keeps another time', async () => {
    mockMember = memberFixture({ profile: { timezone: 'America/New_York' } });
    mockSave.mockResolvedValue({});
    await renderKit(<UnitsLanguageScreen />);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await act(async () =>
      fireEvent.press(screen.getByRole('button', { name: `Use this phone’s time zone (${zone})` })),
    );
    expect(mockSave).toHaveBeenCalledWith({ timezone: zone });
  });

  it('does not offer another name for the same time zone', async () => {
    mockMember = memberFixture({
      profile: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
    await renderKit(<UnitsLanguageScreen />);
    expect(screen.queryByText(/^Use this phone’s time zone/)).toBeNull();
  });

  it('a choice the server took stays when this phone could not keep its copy', async () => {
    mockSave.mockResolvedValue({});
    mockMember.store.updateProfile.mockRejectedValueOnce(new Error('disk full'));
    await renderKit(<UnitsLanguageScreen />);
    await pick('lb');
    expect(screen.getByRole('radio', { name: 'lb' })).toBeChecked();
    expect(screen.getByText('Saved.')).toBeOnTheScreen();
    expectNoSupportReference();
    // The next change writes the whole copy again, with nothing the server already has sent twice.
    await pick('in');
    expect(mockSave).toHaveBeenLastCalledWith({ lengthUnit: 'in' });
    expect(mockMember.store.updateProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ weightUnit: 'lb', lengthUnit: 'in' }),
    );
  });

  it('a language or time zone the server took is used even when this phone could not keep its copy', async () => {
    mockSave.mockResolvedValue({});
    mockMember.store.updateProfile.mockRejectedValue(new Error('disk full'));
    await renderKit(<UnitsLanguageScreen />);
    await enterZone('Europe/London');
    expect(mockResync).toHaveBeenCalledWith('Europe/London');
    await pick('हिन्दी');
    expect(getCurrentLocale()).toBe('hi');
  });

  it('a failed save puts the choice back, says so and never shows the server words', async () => {
    mockSave.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<UnitsLanguageScreen />);
    await pick('lb');
    expect(screen.getByText(/You’re offline/)).toBeOnTheScreen();
    expectSupportReference();
    expect(screen.getByRole('radio', { name: 'kg' })).toBeChecked();
    expect(mockMember.store.updateProfile).not.toHaveBeenCalled();
    expect(getCurrentLocale()).toBe('en');
  });
});
