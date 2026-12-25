import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type KeyboardEvent,
} from 'react-native';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { Field } from '../Field';
import { revealDelta } from '../keyboard';
import { Screen } from '../Screen';

/**
 * QA-3 (found by MB-1.offline on the OnePlus CPH2381): on a sign-in or sign-up screen the soft keyboard covered the lower
 * inputs, Password included, and the action button. The shared Screen now keeps its content clear of the keyboard and
 * scrolls the focused input into view, at any text size.
 */
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => mockInsets,
}));

const WINDOW = 914;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));

describe('revealDelta: how far the focused input must move to clear the keyboard', () => {
  it('is zero when the input and the room under it are already above the keyboard', () => {
    expect(revealDelta({ top: 300, bottom: 380 }, 600, 48)).toBe(0);
  });
  it('is the distance the input and its margin are hidden by', () => {
    expect(revealDelta({ top: 560, bottom: 640 }, 600, 48)).toBe(88);
  });
  it('never scrolls an input off the top to show its margin: an input that cannot fit stays where its top is visible', () => {
    expect(revealDelta({ top: 100, bottom: 700 }, 600, 48)).toBe(0);
  });
  it('is never negative (an input higher than the keyboard is not pulled down)', () => {
    expect(revealDelta({ top: 0, bottom: 40 }, 600, 48)).toBe(0);
  });
});

type Handler = (event: KeyboardEvent) => void;
const handlers = new Map<string, Handler>();
const scrolls: { x?: number; y?: number; animated?: boolean }[] = [];

beforeEach(() => {
  mockInsets.bottom = 0;
  handlers.clear();
  scrolls.length = 0;
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, handler: Handler) => {
    handlers.set(name, handler);
    return { remove: () => handlers.delete(name) };
  }) as never);
  jest
    .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo')
    .mockImplementation(
      ((options: { x?: number; y?: number; animated?: boolean }) =>
        void scrolls.push(options)) as never,
    );
});
afterEach(() => jest.restoreAllMocks());

async function mount(foot?: React.ReactNode) {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(
    <ThemeProvider store={store}>
      <Screen foot={foot}>
        <Field label="Email" testID="email" />
        <Field label="Password" testID="password" />
      </Screen>
    </ThemeProvider>,
  );
  restingPadding = bottomPadding();
}
const keyboard = (height: number) =>
  ({
    endCoordinates: { height, screenY: WINDOW - height, width: 411, screenX: 0 },
  }) as KeyboardEvent;
const show = (height: number) =>
  act(() => {
    (handlers.get('keyboardDidShow') ?? handlers.get('keyboardWillShow'))?.(keyboard(height));
  });
const hide = () =>
  act(() => {
    (handlers.get('keyboardDidHide') ?? handlers.get('keyboardWillHide'))?.(keyboard(0));
  });
let restingPadding = 0;
const bottomPadding = () => {
  const view = screen.UNSAFE_getByType(ScrollView);
  return Number(StyleSheet.flatten(view.props.contentContainerStyle).paddingBottom ?? 0);
};
/** Makes the Password field report that it sits at `y` (window coordinates) when it has the focus. */
function focusPasswordAt(y: number, height = 56) {
  const input = screen.getByTestId('password');
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
    measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) =>
      done(0, y, 300, height),
  } as never);
  return input;
}

describe('the Screen with the soft keyboard open', () => {
  it('adds room under its content as tall as the keyboard, so the lowest input and its button can scroll above it', async () => {
    await mount();
    const resting = bottomPadding();
    show(300);
    expect(bottomPadding()).toBeGreaterThanOrEqual(resting + 300 - 48);
    expect(bottomPadding()).toBeGreaterThan(resting);
  });

  it('lifts what stays under the page above the keyboard, and gives the room once', async () => {
    await mount(<Text>Not saved</Text>);
    const lift = () =>
      Number(StyleSheet.flatten(screen.getByTestId('screen-foot').props.style).marginBottom ?? 0);
    expect(lift()).toBe(0);
    show(300);
    expect(lift()).toBe(300);
    expect(bottomPadding()).toBe(restingPadding);
    hide();
    expect(lift()).toBe(0);
  });

  it('counts what stays under the page when it looks for a hidden input', async () => {
    await mount(<Text>Not saved</Text>);
    fireEvent(screen.getByTestId('screen-foot'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 411, height: 120 } },
    });
    // The keyboard and the foot leave 914 - 300 - 120 = 494; the input ends at 456 and keeps 96 under it: 58 too low.
    focusPasswordAt(400);
    show(300);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(scrolls).toEqual([{ y: 58, animated: true }]);
  });

  // A floating Android keyboard can be reported as shorter than the system bar, which comes out below zero.
  it('never pulls the foot down for a keyboard reported with a height below zero', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await mount(<Text>Not saved</Text>);
    show(-48);
    const style = StyleSheet.flatten(screen.getByTestId('screen-foot').props.style);
    expect(style.marginBottom).toBe(0);
  });

  it('gives the room back when the keyboard closes', async () => {
    await mount();
    const resting = bottomPadding();
    show(300);
    hide();
    expect(bottomPadding()).toBe(resting);
  });

  it('scrolls the focused input above the keyboard when it is hidden behind it', async () => {
    await mount();
    focusPasswordAt(700);
    show(300);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(scrolls).toHaveLength(1);
    expect((scrolls[0]?.y ?? 0) > 0).toBe(true);
    // The input's bottom edge (756) plus its margin must end above the keyboard's top edge (614) after the scroll.
    expect(756 - (scrolls[0]?.y ?? 0) + 48).toBeLessThanOrEqual(WINDOW - 300);
  });

  it('does not scroll when the focused input is already above the keyboard', async () => {
    await mount();
    focusPasswordAt(200);
    show(300);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(scrolls).toEqual([]);
  });

  it('does nothing about the keyboard when no input has the focus', async () => {
    await mount();
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(null as never);
    show(300);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(scrolls).toEqual([]);
  });
});

describe('the Screen with a system bar under the content', () => {
  it('leaves out of the room the part of the keyboard that the system bar already covers', async () => {
    mockInsets.bottom = 48;
    await mount();
    show(300);
    expect(bottomPadding() - restingPadding).toBe(252);
  });

  // React Native on Android already reports the keyboard without the system bar (ReactRootView: ime bottom - bars bottom).
  it('on Android gives the reported height whole, so nothing at the foot is clipped by the bar', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockInsets.bottom = 48;
    await mount();
    show(300);
    expect(bottomPadding() - restingPadding).toBe(300);
  });

  it('on Android counts the bar under the keyboard when it looks for a hidden input', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockInsets.bottom = 48;
    await mount();
    // The keyboard and the bar leave 914 - 300 - 48 = 566; the input ends at 530 and keeps 96 under it: 60 too low.
    focusPasswordAt(474, 56);
    show(300);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(scrolls).toEqual([{ y: 60, animated: true }]);
  });

  it('adds no room for a keyboard that is no taller than the system bar', async () => {
    mockInsets.bottom = 48;
    await mount();
    show(40);
    expect(bottomPadding() - restingPadding).toBe(0);
  });

  it('does not scroll if the screen goes away before the keyboard has settled', async () => {
    await mount();
    focusPasswordAt(700);
    show(300);
    screen.unmount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(scrolls).toEqual([]);
  });

  it('does not scroll if the keyboard closes before the focused input is measured', async () => {
    await mount();
    focusPasswordAt(700);
    show(300);
    hide();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(scrolls).toEqual([]);
  });
});

describe('the Screen when the focus moves while the keyboard stays open', () => {
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
  /** A focused input object that reports `y`; a new object each call stands for a different input. */
  const inputAt = (y: number) =>
    ({
      measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) =>
        done(0, y, 300, 56),
    }) as never;

  it('scrolls the newly focused input above the keyboard after a tap, without the keyboard closing', async () => {
    await mount();
    const email = inputAt(200);
    const password = inputAt(700);
    const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(email);
    show(300);
    await settle();
    expect(scrolls).toEqual([]);
    focused.mockReturnValue(password);
    fireEvent(screen.UNSAFE_getByType(ScrollView), 'touchEnd');
    await settle();
    expect(scrolls).toHaveLength(1);
    expect(756 - (scrolls[0]?.y ?? 0) + 48).toBeLessThanOrEqual(WINDOW - 300);
  });

  it('does not pull the field back when the member scrolls away with the same input still focused', async () => {
    await mount();
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(inputAt(700));
    show(300);
    await settle();
    expect(scrolls).toHaveLength(1);
    fireEvent(screen.UNSAFE_getByType(ScrollView), 'touchEnd');
    await settle();
    expect(scrolls).toHaveLength(1);
  });

  it('adds the current scroll position to the distance, so the move is from where the content is', async () => {
    await mount();
    fireEvent.scroll(screen.UNSAFE_getByType(ScrollView), {
      nativeEvent: { contentOffset: { y: 1000 } },
    });
    focusPasswordAt(700);
    show(300);
    await settle();
    expect(scrolls).toHaveLength(1);
    expect((scrolls[0]?.y ?? 0) > 1000).toBe(true);
  });

  it('ignores a touch while the keyboard is closed', async () => {
    await mount();
    // Hidden even without a keyboard (the window ends at 914), so only the closed keyboard keeps the touch from scrolling.
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(inputAt(900));
    fireEvent(screen.UNSAFE_getByType(ScrollView), 'touchEnd');
    await settle();
    expect(scrolls).toEqual([]);
  });
});
