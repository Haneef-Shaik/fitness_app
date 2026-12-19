import { resolveFontScale } from '../ThemeProvider';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

// QA-3: the 200% text check on a shared phone whose text size cannot be changed. Only a journey build sets the override.
describe('resolveFontScale', () => {
  it('follows the system text size when nothing is set (every build but a journey build)', () => {
    expect(resolveFontScale(1, undefined)).toBe(1);
    expect(resolveFontScale(1.3, undefined)).toBe(1.3);
    expect(resolveFontScale(1.3, '')).toBe(1.3);
  });

  it('uses the journey build text size when one is set', () => {
    expect(resolveFontScale(1, '2')).toBe(2);
    expect(resolveFontScale(1.15, '1.5')).toBe(1.5);
  });

  it('ignores a value that is not a text size from 100% to 300%', () => {
    for (const bad of ['abc', '0', '0.5', '-2', '4', 'NaN', 'Infinity'])
      expect(resolveFontScale(1.15, bad)).toBe(1.15);
  });

  it('is not set in this test run, so the app under test follows the system', () => {
    expect(process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE).toBeUndefined();
  });
});
