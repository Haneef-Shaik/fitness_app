/** I-05 progress photos (SC-3 attempt 2; PRD 11.1, 19.2 I, 19.3 states; AC44 storage messaging). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { PhotoError, type PhotoClient, type ProgressPhoto } from '@/data/photos';
import { PhotosScreen } from '../PhotosScreen';
import type { PhotoPicker } from '../photo-picker';
import { memberFixture, type MemberFixture } from './member-fixtures';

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
let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}`,
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: jest.fn(),
    canGoBack: () => true,
    replace: jest.fn(),
  }),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const photo = (n: number, takenOn: string, over: Partial<ProgressPhoto> = {}): ProgressPhoto => ({
  id: `40000000-0000-4000-8000-00000000000${n}`,
  assetId: `30000000-0000-4000-8000-00000000000${n}`,
  takenOn,
  view: 'front',
  label: '',
  caption: '',
  revision: n,
  createdAt: `${takenOn}T05:00:00Z`,
  ...over,
});
const USAGE = { bytes: 3_145_728, assets: 2, limitBytes: 1_073_741_824, limitAssets: 2000 };

function fakeClient(photos: ProgressPhoto[] = []) {
  return {
    load: jest.fn(async () => photos),
    usage: jest.fn(async () => ({ ...USAGE, assets: photos.length })),
    url: jest.fn(async (assetId: string) => `http://backend/signed/${assetId}?token=${mockUuid}`),
    upload: jest.fn(async () => {}),
    remove: jest.fn(async () => {}),
    purgePending: jest.fn(async () => {}),
  } satisfies PhotoClient;
}
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
const picker = (result: Awaited<ReturnType<PhotoPicker['pick']>>): PhotoPicker => ({
  pick: jest.fn(async () => result),
});

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockUuid = 0;
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

async function open(client: PhotoClient, pick: PhotoPicker = picker(null)) {
  await renderKit(<PhotosScreen client={client} picker={pick} />);
  await act(async () => {});
}

describe('PhotosScreen (I-05) states', () => {
  it('says photos are private and shows a new member an empty state, with no sample photos', async () => {
    const client = fakeClient();
    await renderKit(<PhotosScreen client={client} picker={picker(null)} />);
    expect(screen.getByText('Loading your photos')).toBeOnTheScreen();
    await act(async () => {});
    expect(screen.getByText('Only you can see these')).toBeOnTheScreen();
    expect(screen.getByText('No progress photos yet')).toBeOnTheScreen();
    expect(screen.queryByTestId(/^photo-tile/)).toBeNull();
    expect(screen.queryByText('Compare 2 photos')).toBeNull();
  });

  it('lists the member’s photos newest first with their date and view, from 300-second URLs', async () => {
    const client = fakeClient([photo(2, '2026-12-01'), photo(1, '2026-11-01', { view: 'side' })]);
    await open(client);
    expect(screen.getByText('1 Dec 2026 · front')).toBeOnTheScreen();
    expect(screen.getByText('1 Nov 2026 · side')).toBeOnTheScreen();
    expect(screen.getByLabelText('Progress photo, 1 Dec 2026 · front')).toHaveProp('source', {
      uri: expect.stringContaining('/signed/30000000-0000-4000-8000-000000000002'),
    });
    expect(client.url).toHaveBeenCalledTimes(2);
  });

  it('shows how much of the 1 GB and 2,000-photo allowance is used (AC44)', async () => {
    await open(fakeClient([photo(1, '2026-12-01')]));
    expect(screen.getByText('3 MB of 1 GB used · 1 of 2,000 photos')).toBeOnTheScreen();
  });

  it('signs the URLs again before they expire', async () => {
    const client = fakeClient([photo(1, '2026-12-01')]);
    await open(client);
    expect(client.url).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(240_000);
    });
    expect(client.url).toHaveBeenCalledTimes(2);
  });

  it('says photos need a connection when offline, and loads on retry', async () => {
    const client = fakeClient([photo(1, '2026-12-01')]);
    client.load.mockRejectedValueOnce(new PhotoError('offline'));
    await open(client);
    expect(screen.getByText('Photos need a connection')).toBeOnTheScreen();
    expect(screen.queryByTestId(/^photo-tile/)).toBeNull();
    await act(async () => fireEvent.press(screen.getByText('Retry')));
    expect(screen.getByText('1 Dec 2026 · front')).toBeOnTheScreen();
  });

  it('shows an error with a retry when the photos cannot be loaded', async () => {
    const client = fakeClient();
    client.load.mockRejectedValueOnce(new Error('boom'));
    await open(client);
    expect(screen.getByText('Your photos couldn’t be loaded')).toBeOnTheScreen();
    expect(screen.queryByText('boom')).toBeNull();
    await act(async () => fireEvent.press(screen.getByText('Retry')));
    expect(screen.getByText('No progress photos yet')).toBeOnTheScreen();
  });

  it('a re-signed URL replaces the old one at 240 s, not before; a failed re-sign keeps the last one', async () => {
    const client = fakeClient([photo(1, '2026-12-01')]);
    let token = 0;
    client.url.mockImplementation(
      async (assetId: string) => `http://backend/signed/${assetId}?token=t${++token}`,
    );
    await open(client);
    const image = () => screen.getByLabelText('Progress photo, 1 Dec 2026 · front');
    expect(image()).toHaveProp('source', { uri: expect.stringContaining('token=t1') });
    await act(async () => {
      jest.advanceTimersByTime(239_999);
    });
    expect(client.url).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(client.url).toHaveBeenCalledTimes(2);
    expect(image()).toHaveProp('source', { uri: expect.stringContaining('token=t2') });
    client.url.mockRejectedValueOnce(new PhotoError('offline'));
    await act(async () => {
      jest.advanceTimersByTime(240_000);
    });
    expect(image()).toHaveProp('source', { uri: expect.stringContaining('token=t2') });
  });

  it('a failing purge or quota read still shows the photos, without the usage line', async () => {
    const client = fakeClient([photo(1, '2026-12-01')]);
    client.purgePending.mockRejectedValueOnce(new Error('purge'));
    client.usage.mockRejectedValueOnce(new Error('usage'));
    await open(client);
    expect(screen.getByText('1 Dec 2026 · front')).toBeOnTheScreen();
    expect(screen.queryByText(/ used · /)).toBeNull();
  });

  it('purges images left from an earlier delete when it loads', async () => {
    const client = fakeClient();
    await open(client);
    expect(client.purgePending).toHaveBeenCalled();
  });
});

describe('PhotosScreen (I-05) compare and delete', () => {
  it('compares two chosen photos side by side, with a text equivalent', async () => {
    await open(fakeClient([photo(2, '2026-12-01'), photo(1, '2026-11-01')]));
    expect(screen.queryByText('Compare 2 photos')).toBeNull();
    fireEvent.press(screen.getByTestId('photo-tile-30000000-0000-4000-8000-000000000001'));
    fireEvent.press(screen.getByTestId('photo-tile-30000000-0000-4000-8000-000000000002'));
    fireEvent.press(screen.getByText('Compare 2 photos'));
    expect(screen.getByText('Compare photos')).toBeOnTheScreen();
    expect(screen.getByText('1 Nov 2026 · front beside 1 Dec 2026 · front')).toBeOnTheScreen();
    expect(screen.getAllByLabelText(/^Progress photo, /)).toHaveLength(2);
    fireEvent.press(screen.getByText('Done'));
    expect(screen.getByText('Progress photos')).toBeOnTheScreen();
  });

  it('a third choice keeps the last two chosen; tapping a chosen photo unchooses it', async () => {
    await open(
      fakeClient([photo(3, '2026-12-01'), photo(2, '2026-11-01'), photo(1, '2026-10-01')]),
    );
    const tile = (n: number) =>
      screen.getByTestId(`photo-tile-30000000-0000-4000-8000-00000000000${n}`);
    fireEvent.press(tile(1));
    fireEvent.press(tile(2));
    fireEvent.press(tile(3));
    expect(tile(1)).toHaveProp('accessibilityState', expect.objectContaining({ checked: false }));
    expect(tile(2)).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
    expect(tile(3)).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
    fireEvent.press(screen.getByText('Compare 2 photos'));
    expect(screen.getByText('1 Nov 2026 · front beside 1 Dec 2026 · front')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Done'));
    fireEvent.press(tile(3));
    expect(tile(3)).toHaveProp('accessibilityState', expect.objectContaining({ checked: false }));
    expect(screen.queryByText('Compare 2 photos')).toBeNull();
  });

  it('a failed delete keeps the photo and says why; a stale revision says it changed', async () => {
    const client = fakeClient([photo(2, '2026-12-01')]);
    client.remove
      .mockRejectedValueOnce(new PhotoError('offline'))
      .mockRejectedValueOnce(new PhotoError('changed'));
    await open(client);
    fireEvent.press(screen.getByTestId('photo-tile-30000000-0000-4000-8000-000000000002'));
    fireEvent.press(screen.getByText('Delete photo'));
    await act(async () => fireEvent.press(screen.getByText('Delete')));
    expect(screen.getByTestId('photo-delete-error')).toHaveTextContent(/connection/i);
    expect(screen.getByText('1 Dec 2026 · front')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Delete photo'));
    await act(async () => fireEvent.press(screen.getByText('Delete')));
    expect(
      screen.getByText('This photo was changed on another device. Go back to see the latest.'),
    ).toBeOnTheScreen();
  });

  it('deletes one chosen photo only after a confirm, at its revision', async () => {
    const client = fakeClient([photo(2, '2026-12-01')]);
    await open(client);
    fireEvent.press(screen.getByTestId('photo-tile-30000000-0000-4000-8000-000000000002'));
    fireEvent.press(screen.getByText('Delete photo'));
    expect(client.remove).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByText('Delete')));
    expect(client.remove).toHaveBeenCalledWith(
      expect.objectContaining({ id: '40000000-0000-4000-8000-000000000002', revision: 2 }),
      mockMember.profile.id,
      expect.stringMatching(/^00000000-/),
    );
    expect(client.load).toHaveBeenCalledTimes(2);
  });

  it('a retried delete after a lost reply sends the same operation id', async () => {
    const client = fakeClient([photo(2, '2026-12-01')]);
    client.remove.mockRejectedValueOnce(new PhotoError('offline'));
    await open(client);
    fireEvent.press(screen.getByTestId('photo-tile-30000000-0000-4000-8000-000000000002'));
    for (let i = 0; i < 2; i += 1) {
      fireEvent.press(screen.getByText('Delete photo'));
      await act(async () => fireEvent.press(screen.getByText('Delete')));
    }
    expect(screen.queryByText('No connection. Try again when you’re online.')).toBeNull();
    const [first, second] = client.remove.mock.calls as unknown as [unknown, unknown, string][];
    expect(second![2]).toBe(first![2]);
  });
});

describe('PhotosScreen (I-05) add', () => {
  it('uploads a chosen, stripped photo with its date and view, then shows it', async () => {
    const client = fakeClient();
    const pick = picker({ bytes: JPEG, type: 'image/jpeg' });
    await open(client, pick);
    client.load.mockResolvedValue([photo(1, '2026-12-05')]);
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    expect(
      screen.getByText('Location and camera details are removed before upload.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Each photo can be up to 5 MB. You have 1 GB and 2,000 photos in all.'),
    ).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    expect(screen.getByText(/Photo chosen/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText('side'));
    fireEvent.changeText(screen.getByLabelText('Caption (optional)'), 'Week 4');
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(client.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        takenOn: '2026-12-05',
        view: 'side',
        caption: 'Week 4',
        label: '',
      }),
      { bytes: JPEG, type: 'image/jpeg' },
      mockMember.profile.id,
    );
    expect(screen.getByText('5 Dec 2026 · front')).toBeOnTheScreen();
  });

  it('keeps the same draft ids when a failed upload is retried', async () => {
    const client = fakeClient();
    client.upload.mockRejectedValueOnce(new PhotoError('offline'));
    await open(client, picker({ bytes: JPEG, type: 'image/jpeg' }));
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(screen.getByText('No connection. Try again when you’re online.')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    const [first, second] = client.upload.mock.calls as unknown as [
      { photoId: string; intentId: string; saveId: string },
    ][];
    expect(second![0]).toEqual(first![0]);
  });

  it.each([
    [
      'storage_full',
      'Photo storage is full. Delete some photos to add more; logging works as usual.',
    ],
    ['too_large', 'This photo is over 5 MB. Choose a smaller one or retake it at a lower size.'],
    ['busy', 'Too many uploads are waiting. Wait a few minutes, then try again.'],
    ['rejected', 'This file couldn’t be stored as a photo. Choose another JPEG or PNG.'],
  ] as const)('explains a %s refusal in fixed words', async (code, copy) => {
    const client = fakeClient();
    client.upload.mockRejectedValueOnce(new PhotoError(code));
    await open(client, picker({ bytes: JPEG, type: 'image/jpeg' }));
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(screen.getByText(copy)).toBeOnTheScreen();
  });

  it('a picked file the phone cannot use is explained, and nothing is uploaded', async () => {
    const client = fakeClient();
    const pick: PhotoPicker = {
      pick: jest.fn(async () => Promise.reject(new PhotoError('heic' as never))),
    };
    await open(client, pick);
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    expect(
      screen.getByText('HEIC photos aren’t supported yet. Save it as JPEG, then choose it again.'),
    ).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(screen.getByText('Choose a photo first.')).toBeOnTheScreen();
    expect(client.upload).not.toHaveBeenCalled();
  });

  it('a retry resends the first attempt’s details with the same ids; the details stay locked until a new pick', async () => {
    const client = fakeClient();
    client.upload.mockRejectedValueOnce(new PhotoError('offline'));
    const pick = picker({ bytes: JPEG, type: 'image/jpeg' });
    await open(client, pick);
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    fireEvent.changeText(screen.getByLabelText('Caption (optional)'), 'First');
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(
      screen.getByText(
        'Trying again with the same details. To change them, choose the photo again.',
      ),
    ).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Caption (optional)'), 'Edited');
    fireEvent.press(screen.getByText('back'));
    client.upload.mockRejectedValueOnce(new PhotoError('offline'));
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    const calls = client.upload.mock.calls as unknown as [Record<string, string>][];
    expect(calls[1]![0]).toEqual(calls[0]![0]);
    expect(calls[1]![0]).toMatchObject({ caption: 'First', view: 'front' });
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    fireEvent.changeText(screen.getByLabelText('Caption (optional)'), 'Edited');
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(calls[2]![0]).toMatchObject({ caption: 'Edited' });
    expect(calls[2]![0]!.photoId).not.toBe(calls[0]![0]!.photoId);
  });

  it('an expired reservation is retried once with a new intent id, keeping the photo and save ids', async () => {
    const client = fakeClient();
    client.upload.mockRejectedValueOnce(new PhotoError('expired'));
    await open(client, picker({ bytes: JPEG, type: 'image/jpeg' }));
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    const calls = client.upload.mock.calls as unknown as [Record<string, string>][];
    expect(calls).toHaveLength(2);
    expect(calls[1]![0]!.intentId).not.toBe(calls[0]![0]!.intentId);
    expect(calls[1]![0]).toMatchObject({
      photoId: calls[0]![0]!.photoId,
      saveId: calls[0]![0]!.saveId,
    });
    expect(screen.queryByTestId('photo-add-error')).toBeNull();
  });

  it.each([
    ['2026-02-31', 'Enter a real date, like 2026-12-05.'],
    ['2026-13-01', 'Enter a real date, like 2026-12-05.'],
    ['2026-12-07', 'Choose a date no later than tomorrow.'],
  ])('refuses the date %s before anything is uploaded', async (date, copy) => {
    const client = fakeClient();
    await open(client, picker({ bytes: JPEG, type: 'image/jpeg' }));
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    fireEvent.changeText(screen.getByLabelText('Date taken (YYYY-MM-DD)'), date);
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(screen.getByTestId('photo-add-error')).toHaveTextContent(copy);
    expect(client.upload).not.toHaveBeenCalled();
  });

  it('the date defaults to the member’s local day, not the UTC one', async () => {
    jest.setSystemTime(new Date('2026-12-05T20:00:00Z'));
    const client = fakeClient();
    await open(client, picker({ bytes: JPEG, type: 'image/jpeg' }));
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(client.upload).toHaveBeenCalledWith(
      expect.objectContaining({ takenOn: '2026-12-06' }),
      expect.anything(),
      mockMember.profile.id,
    );
  });

  it('a custom view needs a label', async () => {
    const client = fakeClient();
    await open(client, picker({ bytes: JPEG, type: 'image/jpeg' }));
    fireEvent.press(screen.getAllByText('Add photo')[0]!);
    await act(async () => fireEvent.press(screen.getByText('Choose a photo')));
    fireEvent.press(screen.getByText('custom'));
    await act(async () => fireEvent.press(screen.getByText('Save photo')));
    expect(
      screen.getByText('A custom view needs a label of up to 40 characters.'),
    ).toBeOnTheScreen();
    expect(client.upload).not.toHaveBeenCalled();
  });
});
