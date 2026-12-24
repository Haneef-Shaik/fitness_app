import { fireEvent, screen } from '@testing-library/react-native';
import { Switch } from 'react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { EligibilityScreen } from '../EligibilityScreen';
import { OWNER, renderThemed, settle } from './support';

const mockApi = {
  loadCurrentNotices: jest.fn(),
  activateMember: jest.fn(),
  providerName: jest.fn(),
};
const mockDrafts = {
  load: jest.fn(),
  save: jest.fn(),
  clear: jest.fn(),
};
const mockSignOut = jest.fn();
const mockNotKept = jest.fn();
jest.mock('../password-notice', () => ({
  passwordNotKept: (...args: unknown[]) => mockNotKept(...args),
}));

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  supabase: null,
  requireBackend: () => ({}),
}));
jest.mock('../onboarding-api', () => ({
  loadCurrentNotices: (...args: unknown[]) => mockApi.loadCurrentNotices(...args),
  activateMember: (...args: unknown[]) => mockApi.activateMember(...args),
  providerName: (...args: unknown[]) => mockApi.providerName(...args),
}));
jest.mock('../session-actions', () => ({
  eligibilityDrafts: {
    load: (...args: unknown[]) => mockDrafts.load(...args),
    save: (...args: unknown[]) => mockDrafts.save(...args),
    clear: (...args: unknown[]) => mockDrafts.clear(...args),
  },
  signOutAndForget: (...args: unknown[]) => mockSignOut(...args),
}));

const NOTICES = { terms: 'terms-v2', privacy: 'privacy-v3' };
/** The adult date of birth for any run: always more than 18 years before the test clock. */
const ADULT_DOB = '1990-01-01';

beforeEach(() => {
  setCurrentLocale('en');
  mockApi.loadCurrentNotices.mockResolvedValue(NOTICES);
  mockApi.activateMember.mockResolvedValue(undefined);
  mockApi.providerName.mockResolvedValue(null);
  mockDrafts.load.mockResolvedValue({});
  mockDrafts.save.mockImplementation(async (_id: string, draft: object) => draft);
  mockDrafts.clear.mockResolvedValue(undefined);
  mockSignOut.mockResolvedValue(undefined);
  mockNotKept.mockResolvedValue(false);
});
afterEach(() => setCurrentLocale(undefined));

const noticeSwitch = () => screen.UNSAFE_getByType(Switch);
async function open(onActivated = jest.fn()) {
  await renderThemed(<EligibilityScreen userId={OWNER} onActivated={onActivated} />);
  await settle();
  return onActivated;
}
function fill(name: string, dob: string, accept = true) {
  fireEvent.changeText(screen.getByLabelText(t('authName')), name);
  fireEvent.changeText(screen.getByLabelText(t('authDob')), dob);
  if (accept) fireEvent(noticeSwitch(), 'valueChange', true);
}
const continueButton = () => screen.getByLabelText(t('continue'));

describe('A-14 age and notices (PRD 5.2)', () => {
  it('shows the current notice versions it will record, from the server', async () => {
    await open();
    expect(
      screen.getByLabelText(tf('authAcceptNotices', { terms: 'terms-v2', privacy: 'privacy-v3' })),
    ).toBeTruthy();
  });

  it('keeps Continue off until the name, a date of birth and the acceptance are all given', async () => {
    await open();
    expect(continueButton().props.accessibilityState.disabled).toBe(true);
    fill('Arjun', ADULT_DOB, false);
    expect(continueButton().props.accessibilityState.disabled).toBe(true);
    fireEvent(noticeSwitch(), 'valueChange', true);
    expect(continueButton().props.accessibilityState.disabled).toBe(false);
  });

  it('activates an adult with the current versions, the device zone and language, then clears the draft', async () => {
    const onActivated = await open();
    fill(' Arjun ', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(mockApi.activateMember).toHaveBeenCalledWith({
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      timezone: expect.any(String),
      locale: 'en',
      termsVersion: 'terms-v2',
      privacyVersion: 'privacy-v3',
    });
    expect(mockDrafts.clear).toHaveBeenCalledWith(OWNER);
    expect(onActivated).toHaveBeenCalled();
  });

  it('refuses an under-18 date with a clear message, calls the server for nothing and forgets the draft', async () => {
    const onActivated = await open();
    const year = new Date().getFullYear() - 10;
    fill('Kid', `${year}-06-15`);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.getByText(t('authUnder18Title'))).toBeTruthy();
    expect(screen.getByText(t('authUnder18Body'))).toBeTruthy();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
    expect(mockDrafts.clear).toHaveBeenCalledWith(OWNER);
    expect(onActivated).not.toHaveBeenCalled();
  });

  it('refuses when the server says under 18, even if the device clock thought otherwise', async () => {
    mockApi.activateMember.mockRejectedValue({ code: '22023', message: 'You must be at least 18' });
    await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.getByText(t('authUnder18Title'))).toBeTruthy();
    expect(mockDrafts.clear).toHaveBeenCalledWith(OWNER);
  });

  it('the refusal offers sign out and nothing that continues', async () => {
    await open();
    fill('Kid', `${new Date().getFullYear() - 5}-01-01`);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.queryByLabelText(t('continue'))).toBeNull();
    fireEvent.press(screen.getByLabelText(t('authSignOut')));
    expect(mockSignOut).toHaveBeenCalledWith(OWNER);
  });

  it('asks for a real date instead of guessing', async () => {
    await open();
    fill('Arjun', '1990-02-30');
    fireEvent.press(continueButton());
    await settle();
    expect(screen.getByText(t('authDobInvalid'))).toBeTruthy();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
  });

  it('ends signup when the notices are declined: nothing is written and the draft is forgotten', async () => {
    await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(screen.getByLabelText(t('authDecline')));
    await settle();
    expect(screen.getByText(t('authDeclinedTitle'))).toBeTruthy();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
    expect(mockDrafts.clear).toHaveBeenCalledWith(OWNER);
  });

  it('sends the device time zone to the server, because the server judges the 18th birthday in it', async () => {
    const zone = jest
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ timeZone: 'Pacific/Pago_Pago' } as Intl.ResolvedDateTimeFormatOptions);
    try {
      await open();
      fill('Arjun', ADULT_DOB);
      fireEvent.press(continueButton());
      await settle();
      expect(mockApi.activateMember).toHaveBeenCalledWith(
        expect.objectContaining({ timezone: 'Pacific/Pago_Pago' }),
      );
    } finally {
      zone.mockRestore();
    }
  });

  it('does not count a stale privacy version either: the switch is off and Continue stays disabled', async () => {
    mockDrafts.load.mockResolvedValue({
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      termsVersion: 'terms-v2',
      privacyVersion: 'privacy-v1',
    });
    await open();
    expect(noticeSwitch().props.value).toBe(false);
    expect(continueButton().props.accessibilityState.disabled).toBe(true);
  });

  it('newer notices published while the form was open: says so, reloads them and asks for the acceptance again', async () => {
    mockApi.activateMember.mockRejectedValueOnce({
      code: '22023',
      message: 'Accept the current terms and privacy notice',
    });
    mockApi.loadCurrentNotices
      .mockResolvedValueOnce(NOTICES)
      .mockResolvedValueOnce({ terms: 'terms-v3', privacy: 'privacy-v3' });
    await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.getByText(t('authErrNoticesChanged'))).toBeTruthy();
    expect(mockApi.loadCurrentNotices).toHaveBeenCalledTimes(2);
    expect(noticeSwitch().props.value).toBe(false);
    expect(continueButton().props.accessibilityState.disabled).toBe(true);
    expect(
      screen.getByLabelText(tf('authAcceptNotices', { terms: 'terms-v3', privacy: 'privacy-v3' })),
    ).toBeTruthy();
  });

  it('shows no server text for any failure, whatever it says', async () => {
    for (const failure of [
      { message: 'RAW-SERVER-TEXT' },
      { code: 'XX000', message: 'RAW-SERVER-TEXT' },
      new Error('RAW-SERVER-TEXT'),
    ]) {
      mockApi.activateMember.mockRejectedValueOnce(failure);
      await open();
      fill('Arjun', ADULT_DOB);
      fireEvent.press(continueButton());
      await settle();
      expect(screen.queryByText(/RAW-SERVER-TEXT/)).toBeNull();
      expect(screen.getByText(t('authErrGeneric'))).toBeTruthy();
    }
  });

  it('maps a delivery failure to copy and keeps the form for a retry', async () => {
    mockApi.activateMember.mockRejectedValueOnce({ message: 'Network request failed' });
    await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.getByText(t('authErrNetwork'))).toBeTruthy();
    expect(screen.getByLabelText(t('authName')).props.value).toBe('Arjun');
    fireEvent.press(continueButton());
    await settle();
    expect(mockApi.activateMember).toHaveBeenCalledTimes(2);
  });
});

describe('the device draft survives a kill (box 2)', () => {
  it('shows the saved name, date and acceptance again on the next launch', async () => {
    mockDrafts.load.mockResolvedValue({
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      termsVersion: 'terms-v2',
      privacyVersion: 'privacy-v3',
    });
    await open();
    expect(screen.getByLabelText(t('authName')).props.value).toBe('Arjun');
    expect(screen.getByLabelText(t('authDob')).props.value).toBe(ADULT_DOB);
    expect(noticeSwitch().props.value).toBe(true);
  });

  it('does not count an acceptance of notice versions that are no longer current', async () => {
    mockDrafts.load.mockResolvedValue({
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      termsVersion: 'terms-v1',
      privacyVersion: 'privacy-v3',
    });
    await open();
    expect(noticeSwitch().props.value).toBe(false);
    expect(continueButton().props.accessibilityState.disabled).toBe(true);
  });

  it('writes each typed field to the draft as it is typed, with the versions only once accepted', async () => {
    await open();
    fireEvent.changeText(screen.getByLabelText(t('authName')), 'Arjun');
    expect(mockDrafts.save).toHaveBeenLastCalledWith(OWNER, { name: 'Arjun' });
    fireEvent.changeText(screen.getByLabelText(t('authDob')), ADULT_DOB);
    fireEvent(noticeSwitch(), 'valueChange', true);
    expect(mockDrafts.save).toHaveBeenLastCalledWith(OWNER, {
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      termsVersion: 'terms-v2',
      privacyVersion: 'privacy-v3',
    });
    fireEvent(noticeSwitch(), 'valueChange', false);
    expect(mockDrafts.save).toHaveBeenLastCalledWith(OWNER, {
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
    });
  });
});

describe('a device that cannot read or forget its draft', () => {
  it('an unreadable draft is an empty draft: the form can still be filled and submitted', async () => {
    mockDrafts.load.mockRejectedValue(new Error('secure store failed'));
    const onActivated = await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(onActivated).toHaveBeenCalled();
  });

  it('the under-18 refusal still shows when the draft cannot be forgotten', async () => {
    mockDrafts.clear.mockRejectedValue(new Error('secure store failed'));
    await open();
    fill('Kid', `${new Date().getFullYear() - 10}-06-15`);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.getByText(t('authUnder18Title'))).toBeTruthy();
  });

  it('an activation that went through continues even when the draft cannot be forgotten', async () => {
    mockDrafts.clear.mockRejectedValue(new Error('secure store failed'));
    const onActivated = await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(onActivated).toHaveBeenCalled();
    expect(screen.queryByText(t('authErrGeneric'))).toBeNull();
  });
});

describe('notices that cannot be loaded', () => {
  it('says so, offers Try again, and recovers', async () => {
    mockApi.loadCurrentNotices.mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(screen.getByText(t('authNoticesFailed'))).toBeTruthy();
    fireEvent.press(screen.getByLabelText(t('authRetry')));
    await settle();
    expect(screen.getByLabelText(t('authName'))).toBeTruthy();
  });
});

describe('A-14: a password that was not kept', () => {
  it.each([
    ['en', 'Your password was not kept'],
    ['hi', 'आपका पासवर्ड नहीं रखा गया'],
  ] as const)('is said in %s, without stopping the form', async (locale, title) => {
    setCurrentLocale(locale);
    mockNotKept.mockResolvedValue(true);
    await open();
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByLabelText(t('authName'))).toBeTruthy();
  });

  it('is not mentioned to anyone else', async () => {
    await open();
    expect(screen.queryByText('Your password was not kept')).toBeNull();
  });
});

describe('A-14 name from the sign-in provider', () => {
  const nameField = () => screen.getByLabelText(t('authName'));

  it('fills the name Google gave, still editable, and still asks for the date of birth', async () => {
    mockApi.providerName.mockResolvedValue('Asha Rao');
    await open();
    expect(nameField().props.value).toBe('Asha Rao');
    expect(screen.getByLabelText(t('authDob')).props.value).toBe('');
    expect(continueButton().props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(nameField(), 'Asha');
    expect(nameField().props.value).toBe('Asha');
  });

  it('keeps the name the member already typed over the provider name', async () => {
    mockApi.providerName.mockResolvedValue('Asha Rao');
    mockDrafts.load.mockResolvedValue({ name: 'Ash' });
    await open();
    expect(nameField().props.value).toBe('Ash');
  });

  it('leaves the field empty when the provider name cannot be read', async () => {
    mockApi.providerName.mockRejectedValue(new Error('no session'));
    mockDrafts.load.mockResolvedValue({ dateOfBirth: ADULT_DOB });
    await open();
    expect(nameField().props.value).toBe('');
    expect(screen.getByLabelText(t('authDob')).props.value).toBe(ADULT_DOB);
  });

  it('does not overwrite what the member typed while the provider name was still loading', async () => {
    let answer: (name: string) => void = () => undefined;
    mockApi.providerName.mockReturnValue(new Promise<string>((resolve) => (answer = resolve)));
    await open();
    fireEvent.changeText(nameField(), 'Ash');
    answer('Asha Rao');
    await settle();
    expect(nameField().props.value).toBe('Ash');
  });
});
