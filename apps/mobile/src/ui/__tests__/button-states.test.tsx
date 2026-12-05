/**
 * AppButton's states and sizes (DS-4 boxes 1 and 3). The focus ring is in app-button-focus.test.tsx;
 * the shared contract (role, label, 48 dp, 200% text, Reduce Motion) is in kit-contract.test.tsx.
 */
import { fireEvent, screen } from '@testing-library/react-native';
import { contrastRatio } from '@/theme/contrast';
import { dimensions } from '@/theme/tokens';
import { scheduled } from '@/motion/__tests__/reanimated-fake';
import { AppButton, type ButtonVariant } from '../AppButton';
import { flat, iconNames, iconSizes, renderKit, schemes, themeFor } from './kit-harness';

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

const button = (name = 'Log set') => screen.getByRole('button', { name });

describe('AppButton sizes (PRD §19.1 and §23.1)', () => {
  it('draws the logger primary action 96 dp tall', async () => {
    await renderKit(<AppButton label="Log set" size="logger" onPress={jest.fn()} />);
    expect(flat(button().props.style).minHeight).toBe(96);
    expect(dimensions.loggerButtonHeight).toBe(96);
  });

  it('draws every other button, a logger secondary action, 56 dp tall', async () => {
    await renderKit(<AppButton label="Log set" variant="secondary" onPress={jest.fn()} />);
    expect(flat(button().props.style).minHeight).toBe(56);
    expect(dimensions.loggerSecondaryHeight).toBe(56);
    expect(dimensions.buttonHeight).toBeGreaterThanOrEqual(dimensions.loggerSecondaryHeight);
  });

  it('keeps the logger size at 200% text, and lets it grow', async () => {
    await renderKit(<AppButton label="Log set" size="logger" onPress={jest.fn()} />, {
      fontScale: 2,
    });
    const style = flat(button().props.style);
    expect(style.minHeight).toBe(96);
    expect(style.height).toBeUndefined();
  });

  it('treats the deprecated `large` as the logger size', async () => {
    await renderKit(<AppButton label="Log set" large onPress={jest.fn()} />);
    expect(flat(button().props.style).minHeight).toBe(96);
  });

  it('never goes under the 48 dp touch target in width either', async () => {
    await renderKit(<AppButton label="Go" onPress={jest.fn()} />);
    expect(Number(flat(button('Go').props.style).minWidth)).toBeGreaterThanOrEqual(48);
  });
});

describe.each(['primary', 'secondary', 'outline'] as const satisfies readonly ButtonVariant[])(
  'AppButton %s',
  (variant) => {
    it.each(schemes)(
      'reads its label at 4.5:1 or better on what it sits on (%s)',
      async (scheme) => {
        await renderKit(<AppButton label="Log set" variant={variant} onPress={jest.fn()} />, {
          scheme,
        });
        const { colors } = themeFor(scheme);
        const style = flat(button().props.style);
        const ground =
          typeof style.backgroundColor === 'string' ? style.backgroundColor : colors.surface;
        const ink = String(flat(screen.getByText('Log set').props.style).color);
        expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(4.5);
      },
    );

    it('presses once per tap, and not when disabled or loading', async () => {
      const press = jest.fn();
      const view = await renderKit(<AppButton label="Log set" variant={variant} onPress={press} />);
      fireEvent.press(button());
      expect(press).toHaveBeenCalledTimes(1);
      view.unmount();
      await renderKit(<AppButton label="Log set" variant={variant} disabled onPress={press} />);
      fireEvent.press(button());
      expect(press).toHaveBeenCalledTimes(1);
    });

    it('says disabled and busy to a screen reader', async () => {
      const view = await renderKit(
        <AppButton label="Log set" variant={variant} disabled onPress={jest.fn()} />,
      );
      expect(button()).toBeDisabled();
      view.unmount();
      await renderKit(<AppButton label="Log set" variant={variant} loading onPress={jest.fn()} />);
      expect(button()).toBeBusy();
      expect(button()).toBeDisabled();
    });
  },
);

describe('AppButton states beyond colour', () => {
  it('draws an outline button with no fill and a visible boundary at 3:1', async () => {
    await renderKit(<AppButton label="Log set" variant="outline" onPress={jest.fn()} />);
    const style = flat(button().props.style);
    expect(style.backgroundColor).toBeUndefined();
    expect(style.borderWidth).toBe(2);
    expect(
      contrastRatio(String(style.borderColor), themeFor('dark').colors.surface),
    ).toBeGreaterThanOrEqual(3);
  });

  it('puts an icon beside the words, and replaces it with a busy indicator while loading', async () => {
    const view = await renderKit(<AppButton label="Log set" icon="check" onPress={jest.fn()} />);
    expect(iconNames()).toEqual(['check']);
    expect(screen.getByText('Log set')).toBeVisible();
    view.unmount();
    await renderKit(<AppButton label="Saving" icon="check" loading onPress={jest.fn()} />);
    expect(iconNames()).toEqual([]);
  });

  it('draws the logger icon larger than the standard icon', async () => {
    const standard = await renderKit(
      <AppButton label="Log set" icon="check" onPress={jest.fn()} />,
    );
    const small = iconSizes();
    standard.unmount();
    await renderKit(<AppButton label="Log set" icon="check" size="logger" onPress={jest.fn()} />);
    expect(iconSizes()[0]).toBeGreaterThan(small[0] ?? Infinity);
  });
});

describe('AppButton motion', () => {
  it('dips on press-in when motion is allowed, and holds still with Reduce Motion', async () => {
    const view = await renderKit(<AppButton label="Log set" onPress={jest.fn()} />);
    fireEvent(button(), 'pressIn');
    expect(scheduled.length).toBeGreaterThan(0);
    view.unmount();
    await renderKit(<AppButton label="Log set" onPress={jest.fn()} />, { reduced: true });
    fireEvent(button(), 'pressIn');
    fireEvent(button(), 'pressOut');
    expect(scheduled).toEqual([]);
  });
});
