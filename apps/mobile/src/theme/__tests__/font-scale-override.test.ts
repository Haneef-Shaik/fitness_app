import { Dimensions } from 'react-native';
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

  it('takes both ends of the range: 100% and 300%', () => {
    expect(resolveFontScale(1.3, '1')).toBe(1);
    expect(resolveFontScale(1.3, '3')).toBe(3);
  });
});

describe('the provider reads the override', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE;
    jest.resetModules();
  });

  const fontScaleWith = async (value: string | undefined) => {
    if (value === undefined) delete process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE;
    else process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE = value;
    let seen = 0;
    /* eslint-disable @typescript-eslint/no-require-imports -- the module reads the variable once, when it loads, so each case needs its own copy of it and of React */
    await jest.isolateModulesAsync(async () => {
      const { ThemeProvider, useTheme } =
        require('../ThemeProvider') as typeof import('../ThemeProvider');
      const renderer = require('react-test-renderer') as typeof import('react-test-renderer');
      const { createElement } = require('react') as typeof import('react');
      const Probe = () => {
        seen = useTheme().fontScale;
        return null;
      };
      let tree!: ReturnType<typeof renderer.create>;
      renderer.act(() => {
        tree = renderer.create(createElement(ThemeProvider, null, createElement(Probe)));
      });
      // The provider reads its stored preference once it has mounted: let that settle inside act, then unmount.
      await renderer.act(async () => {});
      renderer.act(() => tree.unmount());
    });
    /* eslint-enable @typescript-eslint/no-require-imports */
    return seen;
  };

  it('a journey build renders at the text size it was built with', async () => {
    expect(await fontScaleWith('1.5')).toBe(1.5);
  });

  it('every other build renders at the system text size', async () => {
    expect(await fontScaleWith(undefined)).toBe(Dimensions.get('window').fontScale);
  });
});
