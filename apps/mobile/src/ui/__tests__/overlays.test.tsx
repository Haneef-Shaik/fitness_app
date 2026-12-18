/** The sheet and the dialog: the two surfaces that open over a screen (docs/22 §3.1). */
import { fireEvent, screen } from '@testing-library/react-native';
import { Modal, ScrollView, Text } from 'react-native';
import { scheduled } from '@/motion/__tests__/reanimated-fake';
import { Dialog } from '../Dialog';
import { Sheet } from '../Sheet';
import { flat, renderKit, schemes } from './kit-harness';

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

const sheet = (props: Partial<React.ComponentProps<typeof Sheet>> = {}) => (
  <Sheet visible title="Add to Today" closeLabel="Close" onDismiss={jest.fn()} {...props}>
    <Text>BODY</Text>
  </Sheet>
);

describe('Sheet', () => {
  it('draws nothing while closed', async () => {
    await renderKit(sheet({ visible: false }));
    expect(screen.queryByText('Add to Today')).toBeNull();
    expect(screen.queryByText('BODY')).toBeNull();
  });

  it.each(schemes)(
    'opens with a heading, a text close control and its content (%s)',
    async (scheme) => {
      await renderKit(sheet(), { scheme });
      expect(screen.getByRole('header', { name: 'Add to Today' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Close' })).toBeOnTheScreen();
      expect(screen.getByText('Close')).toBeVisible();
      expect(screen.getByText('BODY')).toBeOnTheScreen();
    },
  );

  it('tells a screen reader the screen behind is out of reach', async () => {
    await renderKit(sheet(), {});
    expect(screen.getByTestId('sheet').props.accessibilityViewIsModal).toBe(true);
  });

  it('closes from the close control, the system back gesture and a tap on the scrim', async () => {
    const dismiss = jest.fn();
    await renderKit(sheet({ onDismiss: dismiss }));
    fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    screen.UNSAFE_getByType(Modal).props.onRequestClose();
    expect(dismiss).toHaveBeenCalledTimes(2);
    fireEvent.press(screen.getByTestId('sheet-scrim', { includeHiddenElements: true }));
    expect(dismiss).toHaveBeenCalledTimes(3);
  });

  it('keeps the scrim out of a screen reader, which has the close control', async () => {
    await renderKit(sheet());
    const scrim = screen.getByTestId('sheet-scrim', { includeHiddenElements: true });
    expect(scrim.props.accessible).toBe(false);
    expect(scrim.props.importantForAccessibility).toBe('no');
  });

  it('is a 48 dp rounded top with a decorative handle, and a close control 48 dp to touch', async () => {
    await renderKit(sheet());
    const style = flat(screen.getByTestId('sheet').props.style);
    expect(style.borderTopLeftRadius).toBe(48);
    expect(style.borderTopRightRadius).toBe(48);
    expect(
      screen.getByTestId('sheet-handle', { includeHiddenElements: true }).props
        .accessibilityElementsHidden,
    ).toBe(true);
    expect(
      Number(flat(screen.getByRole('button', { name: 'Close' }).props.style).minHeight),
    ).toBeGreaterThanOrEqual(48);
  });

  it('scrolls its content rather than grow past the screen, and fixes no height around text at 200%', async () => {
    await renderKit(sheet(), { fontScale: 2 });
    const scroller = screen.UNSAFE_getByType(ScrollView);
    expect(flat(scroller.props.style).maxHeight).toBeGreaterThan(0);
    expect(flat(screen.getByTestId('sheet').props.style).height).toBeUndefined();
  });

  it('slides in, and with Reduce Motion appears at once', async () => {
    const view = await renderKit(sheet());
    expect(screen.UNSAFE_getByType(Modal).props.animationType).toBe('slide');
    view.unmount();
    await renderKit(sheet(), { reduced: true });
    expect(screen.UNSAFE_getByType(Modal).props.animationType).toBe('none');
    expect(scheduled).toEqual([]);
  });
});

const dialog = (props: Partial<React.ComponentProps<typeof Dialog>> = {}) => (
  <Dialog
    visible
    title="Discard this workout?"
    message="Your 3 logged sets will be removed."
    confirmLabel="Discard"
    cancelLabel="Keep training"
    onConfirm={jest.fn()}
    onCancel={jest.fn()}
    {...props}
  />
);

describe('Dialog', () => {
  it('draws nothing while closed', async () => {
    await renderKit(dialog({ visible: false }));
    expect(screen.queryByText('Discard this workout?')).toBeNull();
  });

  it.each(schemes)(
    'asks in words: a heading, the message, and a text button for each answer (%s)',
    async (scheme) => {
      await renderKit(dialog(), { scheme });
      expect(screen.getByRole('header', { name: 'Discard this workout?' })).toBeOnTheScreen();
      expect(screen.getByText('Your 3 logged sets will be removed.')).toBeVisible();
      for (const name of ['Discard', 'Keep training']) {
        expect(screen.getByRole('button', { name })).toBeOnTheScreen();
        expect(screen.getByText(name)).toBeVisible();
      }
    },
  );

  it('announces itself when it opens and holds a screen reader inside', async () => {
    await renderKit(dialog());
    const box = screen.getByTestId('dialog');
    expect(box.props.accessibilityViewIsModal).toBe(true);
    expect(screen.getByRole('alert', { name: /Your 3 logged sets/ })).toBeOnTheScreen();
  });

  it('answers each button with its own handler, and the system back gesture as a cancel', async () => {
    const [confirm, cancel] = [jest.fn(), jest.fn()];
    await renderKit(dialog({ onConfirm: confirm, onCancel: cancel }));
    fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Keep training' }));
    screen.UNSAFE_getByType(Modal).props.onRequestClose();
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('sends the back gesture to onDismiss when one is given, never to onCancel', async () => {
    const [cancel, dismiss] = [jest.fn(), jest.fn()];
    await renderKit(dialog({ onCancel: cancel, onDismiss: dismiss }));
    screen.UNSAFE_getByType(Modal).props.onRequestClose();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('makes both answers 56 dp tall, stacked so neither is squeezed at 200% text', async () => {
    await renderKit(dialog(), { fontScale: 2 });
    for (const name of ['Discard', 'Keep training']) {
      expect(
        Number(flat(screen.getByRole('button', { name }).props.style).minHeight),
      ).toBeGreaterThanOrEqual(56);
    }
    expect(flat(screen.getByTestId('dialog-actions').props.style).flexDirection).toBe('column');
    expect(flat(screen.getByTestId('dialog').props.style).height).toBeUndefined();
  });

  it('fades in, and with Reduce Motion appears at once', async () => {
    const view = await renderKit(dialog());
    expect(screen.UNSAFE_getByType(Modal).props.animationType).toBe('fade');
    view.unmount();
    await renderKit(dialog(), { reduced: true });
    expect(screen.UNSAFE_getByType(Modal).props.animationType).toBe('none');
  });
});
