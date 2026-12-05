/** The building blocks of PRD §19.3's shared states: loading, empty, filtered-empty, error, unauthorized. */
import { fireEvent, screen } from '@testing-library/react-native';
import { scheduled } from '@/motion/__tests__/reanimated-fake';
import { StatePanel, type StateKind } from '../StatePanel';
import { flat, iconNames, renderKit, schemes } from './kit-harness';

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

const withIcon: Record<Exclude<StateKind, 'loading'>, string> = {
  empty: 'info',
  filteredEmpty: 'search',
  error: 'error',
  unauthorized: 'lock',
};

describe('StatePanel kinds', () => {
  it.each(
    schemes.flatMap((scheme) =>
      Object.keys(withIcon).map((kind) => [scheme, kind as keyof typeof withIcon] as const),
    ),
  )('says a %s %s state with a heading, words and its own icon', async (scheme, kind) => {
    await renderKit(
      <StatePanel kind={kind} title="Nothing here yet" body="Log a session to see it." />,
      { scheme },
    );
    expect(screen.getByRole('header', { name: 'Nothing here yet' })).toBeOnTheScreen();
    expect(screen.getByText('Log a session to see it.')).toBeVisible();
    expect(iconNames()).toEqual([withIcon[kind]]);
  });

  it('gives every state its own icon, so no state is told apart by colour', () => {
    expect(new Set(Object.values(withIcon)).size).toBe(4);
  });

  it('shows loading as a busy wavy bar named by its title, with no stale or wrong content', async () => {
    await renderKit(<StatePanel kind="loading" title="Loading your history" />);
    const bar = screen.getByRole('progressbar', { name: 'Loading your history' });
    expect(bar).toBeBusy();
    expect(screen.getByText('Loading your history')).toBeVisible();
    expect(iconNames()).toEqual([]);
  });

  it('travels the wave while motion is allowed', async () => {
    await renderKit(<StatePanel kind="loading" title="Loading" />);
    expect(scheduled).toEqual([expect.objectContaining({ repeat: -1 })]);
  });

  it('stops the wave with Reduce Motion', async () => {
    await renderKit(<StatePanel kind="loading" title="Loading" />, { reduced: true });
    expect(scheduled).toEqual([]);
  });

  it('interrupts a screen reader for an error, and not for the others', async () => {
    const view = await renderKit(
      <StatePanel kind="error" title="Couldn’t load" body="Check your connection." />,
    );
    expect(screen.getByRole('alert', { name: 'Check your connection.' })).toBeOnTheScreen();
    view.unmount();
    await renderKit(<StatePanel kind="empty" title="Empty" body="Nothing to show." />);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });
});

describe('StatePanel actions', () => {
  it('offers the way forward as a 56 dp text button', async () => {
    const retry = jest.fn();
    await renderKit(
      <StatePanel
        kind="error"
        title="Couldn’t load"
        action={{ label: 'Try again', onPress: retry }}
      />,
    );
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(Number(flat(button.props.style).minHeight)).toBeGreaterThanOrEqual(56);
    fireEvent.press(button);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('offers a second way, quieter, such as clearing filters', async () => {
    const clear = jest.fn();
    await renderKit(
      <StatePanel
        kind="filteredEmpty"
        title="No matches"
        action={{ label: 'Clear filters', onPress: clear }}
        secondaryAction={{ label: 'Change filters', onPress: jest.fn() }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Change filters' })).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Clear filters' }));
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('has no button when it offers no way', async () => {
    await renderKit(<StatePanel kind="unauthorized" title="Not available to you" />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('StatePanel support reference', () => {
  it('shows an error’s support reference as selectable text, for the member to quote', async () => {
    await renderKit(
      <StatePanel
        kind="error"
        title="Couldn’t save"
        supportReference="Support reference: FL-4F2A"
      />,
    );
    const reference = screen.getByText('Support reference: FL-4F2A');
    expect(reference).toBeVisible();
    expect(reference.props.selectable).toBe(true);
  });
});

describe('StatePanel text size', () => {
  it('grows with 200% text and fixes no height around it', async () => {
    await renderKit(
      <StatePanel
        kind="error"
        title="Couldn’t save"
        body="Check your connection and try again."
        testID="panel"
      />,
      { fontScale: 2 },
    );
    expect(flat(screen.getByTestId('panel').props.style).height).toBeUndefined();
  });
});

describe('StatePanel icon and announcement overrides (SC-7)', () => {
  it('draws the icon a state names instead of its kind’s default', async () => {
    await renderKit(<StatePanel kind="empty" title="Gone" icon="help" />);
    expect(iconNames()).toEqual(['help']);
  });

  it('interrupts a screen reader when a state asks to be announced, whatever its kind', async () => {
    await renderKit(
      <StatePanel kind="unauthorized" title="Signed out" body="Sign in again." announce />,
    );
    expect(screen.getByRole('alert', { name: 'Sign in again.' })).toBeOnTheScreen();
  });

  it('stays quiet for an error that asks not to be announced', async () => {
    await renderKit(<StatePanel kind="error" title="Old" body="Shown again." announce={false} />);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });
});
