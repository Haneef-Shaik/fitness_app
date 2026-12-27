import { fireEvent, screen } from '@testing-library/react-native';
import { formatDate, monthName, setCurrentLocale, t, tf } from '@/lib/i18n';
import { PRIVACY_POLICY_URL } from '@/lib/legal-links';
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
const mockBrowser = jest.fn();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockBrowser(...args),
}));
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

const consent = () => screen.getByLabelText(new RegExp(`^${t('authAcceptNotices')}`));
const accepted = () => consent().props.accessibilityState.checked;
/** The date field, whatever it shows: its name starts with its label. */
const dobField = () => screen.getByLabelText(new RegExp(`^${t('authDob')}, `));
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
/** Chooses a date the way a member does: the page of years, the year, the month, the day. */
function pickDob(date: string) {
  const [year, month] = date.split('-').map(Number) as [number, number, number];
  fireEvent.press(dobField());
  for (let page = 0; page < 8 && !screen.queryByLabelText(String(year)); page += 1)
    press(year < new Date().getFullYear() - 25 ? t('dateEarlierYears') : t('dateLaterYears'));
  press(String(year));
  press(monthName(month, 'long'));
  press(formatDate(date, 'long'));
}
async function open(onActivated = jest.fn()) {
  await renderThemed(<EligibilityScreen userId={OWNER} onActivated={onActivated} />);
  await settle();
  return onActivated;
}
function fill(name: string, dob: string, accept = true) {
  fireEvent.changeText(screen.getByLabelText(t('authName')), name);
  pickDob(dob);
  if (accept) fireEvent.press(consent());
}
const continueButton = () => screen.getByLabelText(t('continue'));

describe('A-14 age and notices (PRD 5.2)', () => {
  it('shows the current notice versions it will record, from the server', async () => {
    await open();
    expect(
      screen.getByText(tf('authNoticeVersions', { terms: 'terms-v2', privacy: 'privacy-v3' })),
    ).toBeTruthy();
  });

  it('lets the privacy policy be read before it is accepted, without ticking the box', async () => {
    mockBrowser.mockResolvedValue({ type: 'opened' });
    await open();
    fireEvent.press(screen.getByRole('link', { name: t('legalReadPrivacy') }));
    expect(mockBrowser).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
    expect(accepted()).toBe(false);
  });

  it('shows a version that ends in a date as that date', async () => {
    mockApi.loadCurrentNotices.mockResolvedValue({
      terms: 'development-2026-10-17',
      privacy: 'development-2026-13-99',
    });
    await open();
    expect(
      screen.getByText(
        tf('authNoticeVersions', { terms: '17 Oct 2026', privacy: 'development-2026-13-99' }),
      ),
    ).toBeTruthy();
  });

  it('says nothing is wrong before Continue, then what is missing beside each field, and saves nothing', async () => {
    const errors = ['authNameMissing', 'authDobInvalid', 'authAcceptMissing'] as const;
    await open();
    for (const key of errors) expect(screen.queryByText(t(key))).toBeNull();
    fireEvent.press(continueButton());
    await settle();
    for (const key of errors) expect(screen.getByText(t(key))).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(t('authName')), 'Arjun');
    expect(screen.queryByText(t('authNameMissing'))).toBeNull();
    pickDob(ADULT_DOB);
    expect(screen.queryByText(t('authDobInvalid'))).toBeNull();
    fireEvent.press(continueButton());
    await settle();
    expect(mockApi.activateMember).not.toHaveBeenCalled(); // still not accepted
    fireEvent.press(consent());
    expect(screen.queryByText(t('authAcceptMissing'))).toBeNull();
  });

  it('a name of only spaces is no name', async () => {
    await open();
    fill('   ', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.getByText(t('authNameMissing'))).toBeTruthy();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
  });

  it('a double tap on Continue activates once', async () => {
    let done: () => void = () => undefined;
    mockApi.activateMember.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    fireEvent.press(continueButton());
    done();
    await settle();
    expect(mockApi.activateMember).toHaveBeenCalledTimes(1);
  });

  it('shows the chosen date in words, so the day and the month cannot be mixed up', async () => {
    await open();
    pickDob('1995-08-12');
    expect(dobField().props.accessibilityLabel).toBe(`${t('authDob')}, 12 August 1995`);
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

  it('ends signup when the notices are declined: nothing is written and the draft is forgotten', async () => {
    await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(screen.getByLabelText(t('authDecline')));
    await settle();
    expect(screen.getByText(t('authDeclinedTitle'))).toBeTruthy();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
    expect(mockDrafts.clear).toHaveBeenCalledWith(OWNER);
  });

  it('a decline by mistake can be taken back, with the notices to accept again', async () => {
    await open();
    fill('Arjun', ADULT_DOB);
    press(t('authDecline'));
    await settle();
    press(t('authDeclinedBack'));
    expect(screen.getByLabelText(t('authName')).props.value).toBe('Arjun');
    expect(accepted()).toBe(false);
  });

  it('a decline while the account is being activated does nothing', async () => {
    let done: () => void = () => undefined;
    mockApi.activateMember.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    const onActivated = await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    press(t('authDecline'));
    await settle();
    expect(screen.queryByText(t('authDeclinedTitle'))).toBeNull();
    done();
    await settle();
    expect(onActivated).toHaveBeenCalledTimes(1);
  });

  it('old notices cannot be ticked again while the new ones load', async () => {
    mockApi.activateMember.mockRejectedValueOnce({
      code: '22023',
      message: 'Accept the current terms and privacy notice',
    });
    mockApi.loadCurrentNotices
      .mockResolvedValueOnce(NOTICES)
      .mockReturnValueOnce(new Promise(() => undefined));
    await open();
    fill('Arjun', ADULT_DOB);
    fireEvent.press(continueButton());
    await settle();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(continueButton().props.accessibilityState.disabled).toBe(true);
  });

  it.each(['1095-08-12', '0050-01-01'])(
    'a draft date an older version let through (%s) is asked for again',
    async (dateOfBirth) => {
      mockDrafts.load.mockResolvedValue({ name: 'Arjun', dateOfBirth });
      await open();
      expect(dobField().props.accessibilityLabel).toContain(t('datePlaceholder'));
      fireEvent.press(continueButton());
      await settle();
      expect(screen.getByText(t('authDobInvalid'))).toBeTruthy();
    },
  );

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

  it('does not count a stale privacy version either: it has to be accepted again', async () => {
    mockDrafts.load.mockResolvedValue({
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      termsVersion: 'terms-v2',
      privacyVersion: 'privacy-v1',
    });
    await open();
    expect(accepted()).toBe(false);
    fireEvent.press(continueButton());
    await settle();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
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
    expect(accepted()).toBe(false);
    fireEvent.press(continueButton());
    await settle();
    expect(mockApi.activateMember).toHaveBeenCalledTimes(1); // the refused one only
    expect(
      screen.getByText(tf('authNoticeVersions', { terms: 'terms-v3', privacy: 'privacy-v3' })),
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
    expect(dobField().props.accessibilityLabel).toContain('1 January 1990');
    expect(accepted()).toBe(true);
  });

  it('does not count an acceptance of notice versions that are no longer current', async () => {
    mockDrafts.load.mockResolvedValue({
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      termsVersion: 'terms-v1',
      privacyVersion: 'privacy-v3',
    });
    await open();
    expect(accepted()).toBe(false);
    fireEvent.press(continueButton());
    await settle();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
  });

  it('writes each typed field to the draft as it is typed, with the versions only once accepted', async () => {
    await open();
    fireEvent.changeText(screen.getByLabelText(t('authName')), 'Arjun');
    expect(mockDrafts.save).toHaveBeenLastCalledWith(OWNER, { name: 'Arjun' });
    pickDob(ADULT_DOB);
    fireEvent.press(consent());
    expect(mockDrafts.save).toHaveBeenLastCalledWith(OWNER, {
      name: 'Arjun',
      dateOfBirth: ADULT_DOB,
      termsVersion: 'terms-v2',
      privacyVersion: 'privacy-v3',
    });
    fireEvent.press(consent());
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
    expect(dobField().props.accessibilityLabel).toContain(t('datePlaceholder'));
    fireEvent.press(continueButton());
    await settle();
    expect(mockApi.activateMember).not.toHaveBeenCalled();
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
    expect(dobField().props.accessibilityLabel).toContain('1 January 1990');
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
