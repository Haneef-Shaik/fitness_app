/** AP-8: whatever way the account leaves this phone, its figures leave the home screen. */
import { render } from '@testing-library/react-native';
import { AuthFlow } from '@/features/auth/AuthFlow';
import { WidgetAccountWatch } from '../WidgetAccountWatch';
import { OTHER_USER, USER } from './fixtures';

const mockClear = jest.fn(async () => {});
jest.mock('../publish', () => ({ widgetPublisher: { clear: () => mockClear() } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/features/auth/WelcomeScreen', () => ({ WelcomeScreen: () => null }));

type Listener = (event: string, session: { user: { id: string } } | null) => void;

function harness() {
  let listener: Listener = () => {};
  const unsubscribe = jest.fn();
  const sessionChanged = jest.fn(async () => {});
  const auth = {
    onAuthStateChange: (next: Listener) => {
      listener = next;
      return { data: { subscription: { unsubscribe } } };
    },
  };
  const view = render(<WidgetAccountWatch auth={auth as never} publisher={{ sessionChanged }} />);
  return {
    emit: (...args: Parameters<Listener>) => listener(...args),
    sessionChanged,
    unsubscribe,
    view,
  };
}

describe('WidgetAccountWatch', () => {
  it('reports a sign-out', () => {
    const { emit, sessionChanged } = harness();
    emit('SIGNED_OUT', null);
    expect(sessionChanged).toHaveBeenCalledWith(null);
  });

  it('reports who signed in, so another account takes the old figures down', () => {
    const { emit, sessionChanged } = harness();
    emit('SIGNED_IN', { user: { id: OTHER_USER } });
    emit('TOKEN_REFRESHED', { user: { id: USER } });
    expect(sessionChanged.mock.calls).toEqual([[OTHER_USER], [USER]]);
  });

  it('ignores the initial event: an offline start has no session and is not a sign-out', () => {
    const { emit, sessionChanged } = harness();
    emit('INITIAL_SESSION', null);
    expect(sessionChanged).not.toHaveBeenCalled();
  });

  it('unsubscribes when it goes', () => {
    const { view, unsubscribe } = harness();
    view.unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('the signed-out screens clear the widgets too, for a session lost with nobody watching', () => {
    render(<AuthFlow />);
    expect(mockClear).toHaveBeenCalledTimes(1);
  });
});
