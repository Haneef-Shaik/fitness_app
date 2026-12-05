/** The dev gallery shows every kit component, in both themes and at 200% text (DS-4 box 4's subject). */
import { fireEvent, screen } from '@testing-library/react-native';
import { t } from '@/lib/i18n';
import * as kit from '../index';
import { KitGallery, KitGalleryScreen } from '../KitGallery';
import { iconFontFile } from '@/theme/tokens';
import { flat, isText, renderKit, schemes } from './kit-harness';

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
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const sections = [
  'kitButtons',
  'kitProgress',
  'kitCoach',
  'kitChips',
  'kitRows',
  'kitBanners',
  'kitStates',
  'kitOverlays',
] as const;

describe('KitGallery', () => {
  it.each(schemes)('shows every section under its own heading (%s)', async (scheme) => {
    await renderKit(<KitGalleryScreen />, { scheme });
    expect(screen.getByTestId('kit-gallery')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: t('kitTitle') })).toBeOnTheScreen();
    for (const key of sections)
      expect(screen.getByRole('header', { name: t(key) })).toBeOnTheScreen();
  });

  it('shows each component the kit exports, so a new component cannot be left out of the gallery', () => {
    const fs = jest.requireActual<{ readFileSync(path: string, encoding: 'utf8'): string }>('fs');
    const path = jest.requireActual<{ join(...parts: string[]): string }>('path');
    const source = fs.readFileSync(path.join(__dirname, '../KitGallery.tsx'), 'utf8');
    const shownElsewhere = ['Screen', 'AppText', 'Field', 'Header', 'Choice', 'Icon'];
    for (const name of Object.keys(kit).filter((entry) => !shownElsewhere.includes(entry))) {
      expect(source).toContain(`<${name}`);
    }
  });

  it('gives every progress bar a name and every control a touch target of 48 dp', async () => {
    await renderKit(<KitGalleryScreen />);
    for (const bar of screen.getAllByRole('progressbar')) {
      expect(String(bar.props.accessibilityLabel).length).toBeGreaterThan(0);
    }
    const controls = screen.UNSAFE_root.findAll(
      (node) =>
        typeof node.type === 'string' &&
        ['button', 'radio', 'checkbox'].includes(String(node.props.accessibilityRole)) &&
        typeof node.props.onClick === 'function',
    );
    expect(controls.length).toBeGreaterThan(15);
    for (const node of controls)
      expect(Number(flat(node.props.style).minHeight ?? 0)).toBeGreaterThanOrEqual(48);
  });

  it('opens and closes its sheet and its dialog', async () => {
    await renderKit(<KitGallery />);
    expect(screen.queryByText(t('kitSheetBody'))).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('kitOpenSheet') }));
    expect(screen.getByText(t('kitSheetBody'))).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: t('kitClose') }));
    expect(screen.queryByText(t('kitSheetBody'))).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('kitOpenDialog') }));
    expect(screen.getByText(t('kitDialogBody'))).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: t('kitKeepTraining') }));
    expect(screen.queryByText(t('kitDialogBody'))).toBeNull();
  });

  it('ticks the tickable proposal and moves the unit choice', async () => {
    await renderKit(<KitGallery />);
    const item = screen.getByRole('checkbox', { name: new RegExp(t('kitFoodTitle')) });
    expect(item).not.toBeChecked();
    fireEvent.press(item);
    expect(screen.getByRole('checkbox', { name: new RegExp(t('kitFoodTitle')) })).toBeChecked();
    fireEvent.press(screen.getByRole('radio', { name: t('kitLb') }));
    expect(screen.getByRole('radio', { name: t('kitLb') })).toBeChecked();
    expect(screen.getByRole('radio', { name: t('kitKg') })).not.toBeChecked();
  });

  it('renders at 200% text without a fixed height around any text', async () => {
    await renderKit(<KitGalleryScreen />, { fontScale: 2 });
    // Icons are drawn glyphs, not words: they sit in fixed boxes by design.
    const texts = screen.UNSAFE_root.findAll(
      (node) => isText(node) && flat(node.props.style).fontFamily !== iconFontFile,
    );
    expect(texts.length).toBeGreaterThan(50);
    for (const text of texts) {
      for (let box = text.parent; box; box = box.parent) {
        if ((box.type as unknown) === 'View') expect(flat(box.props.style).height).toBeUndefined();
      }
    }
  });
});
