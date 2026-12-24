/**
 * K-10: MIT, BSD, ISC and Apache ask that their notices travel with the shipped copies, so the licences screen lists every
 * code library and native library with its licence, copyright lines and licence text.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { appRoot, fs, path } from '@/theme/__tests__/node';
import { renderKit } from '@/ui/__tests__/kit-harness';
import data from '../code-licences.generated.json';
import { LicencesScreen } from '../LicencesScreen';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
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

describe('LicencesScreen code libraries', () => {
  it('lists every production dependency of the app under some licence text', () => {
    const { dependencies } = JSON.parse(
      fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    const listed = new Set(
      data.groups.flatMap((group) => group.packages.map((entry) => entry.name)),
    );
    const workspace = '@fitlog/domain';
    expect(Object.keys(dependencies).filter((n) => n !== workspace && !listed.has(n))).toEqual([]);
    // A group with no text is one whose packages all ship no licence file; the screen says so through t().
    for (const group of data.groups)
      if (!group.text) expect(group.packages.every((entry) => 'noFile' in entry)).toBe(true);
      else expect(group.text).not.toMatch(/ships no licence file/);
  });

  it('shows each licence group’s packages, copyright lines and text on request', async () => {
    await renderKit(<LicencesScreen />);
    expect(screen.getByRole('header', { name: 'Code libraries' })).toBeOnTheScreen();
    const group = data.groups[0]!;
    const first = group.packages[0]!;
    await act(async () =>
      fireEvent.press(screen.getByRole('button', { name: `Show licence text, ${group.title}` })),
    );
    const shown = screen.getByText(new RegExp('^' + first.name.replace(/[/.]/g, '\\$&')));
    expect(shown).toHaveTextContent(first.version, { exact: false });
    expect(screen.getByText(group.text)).toBeOnTheScreen();
  });

  it('lists every native library with its licence', async () => {
    await renderKit(<LicencesScreen />);
    expect(screen.getByRole('header', { name: 'Native libraries' })).toBeOnTheScreen();
    for (const entry of data.native) expect(screen.getByText(entry.name)).toBeOnTheScreen();
    expect(data.native.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['SQLCipher', 'Google ML Kit barcode scanning']),
    );
  });

  it('carries the SQLCipher notice its binary form must reproduce', () => {
    const sqlcipher = data.native.find((entry) => entry.name === 'SQLCipher')!;
    expect(sqlcipher.text).toContain('Copyright (c) 2008-2024, ZETETIC LLC');
    expect(sqlcipher.text).toContain('Redistributions in binary form must reproduce');
  });

  it('says which licences are not confirmed or proprietary, in translated copy', async () => {
    await renderKit(<LicencesScreen />);
    const unconfirmed = data.native.filter((entry) => entry.licence === null);
    expect(unconfirmed.length).toBeGreaterThan(0);
    expect(screen.getAllByText('Licence not confirmed yet.')).toHaveLength(unconfirmed.length);
    expect(screen.getAllByText('Proprietary licence, not open source.').length).toBeGreaterThan(0);
  });

  it('shows libyuv’s BSD-3-Clause notice with the Apache licence on the CameraX card', async () => {
    await renderKit(<LicencesScreen />);
    expect(screen.queryByText(/its text is not on file/)).toBeNull();
    await act(async () =>
      fireEvent.press(
        screen.getByRole('button', { name: 'Show licence text, AndroidX CameraX core' }),
      ),
    );
    const shown = screen.getByText(/Copyright 2011 The LibYuv Project Authors/);
    expect(shown).toHaveTextContent(/Apache License/);
    expect(shown).toHaveTextContent(/Redistributions in binary form must reproduce/);
  });

  it('keeps engineering notes out of the names and licences it shows', () => {
    for (const entry of data.native)
      expect(`${entry.name} ${entry.licence}`).not.toMatch(
        /confirm|cached|POM|vendored|transitive|proprietary|\(licence/i,
      );
  });
});
