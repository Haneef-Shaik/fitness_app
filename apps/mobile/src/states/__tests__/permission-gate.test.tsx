/** L-06: the primer appears once before the native prompt and never again after denial (Done-when box 2). */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { renderKit, schemes, words } from '@/ui/__tests__/kit-harness';
import { PermissionGate } from '../PermissionGate';
import type { NativeOutcome, PermissionGateway, PrimerStorage } from '../permission-primer';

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

function memoryStorage(): PrimerStorage {
  const data: Record<string, string> = {};
  return {
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
  };
}

function gatewayFor(outcome: NativeOutcome) {
  const calls: string[] = [];
  const gateway: PermissionGateway & {
    check: jest.Mock;
    request: jest.Mock;
    openSettings: jest.Mock;
  } = {
    check: jest.fn(async () => 'undetermined' as const),
    request: jest.fn(async () => {
      calls.push('native prompt');
      return outcome;
    }),
    openSettings: jest.fn(async () => {}),
  };
  return { gateway, calls };
}

const PRIMER_TITLE = 'Turn on workout reminders?';
const MANUAL_TITLE = 'Reminders are off';

async function settle() {
  await act(async () => {});
}

describe('PermissionGate', () => {
  it.each(schemes)('shows the primer before anything else in %s, and no native prompt yet', async (scheme) => {
    const { gateway } = gatewayFor('granted');
    await renderKit(
      <PermissionGate kind="notifications" gateway={gateway} storage={memoryStorage()}>
        <Text>Reminders are on</Text>
      </PermissionGate>,
      { scheme },
    );
    await waitFor(() => expect(screen.getByRole('header', { name: PRIMER_TITLE })).toBeOnTheScreen());
    expect(gateway.request).not.toHaveBeenCalled();
    expect(screen.queryByText('Reminders are on')).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeOnTheScreen();
  });

  it('asks the system only after Continue, then shows the content on a grant', async () => {
    const { gateway, calls } = gatewayFor('granted');
    await renderKit(
      <PermissionGate kind="notifications" gateway={gateway} storage={memoryStorage()}>
        <Text>Reminders are on</Text>
      </PermissionGate>,
    );
    await waitFor(() => screen.getByRole('button', { name: 'Continue' }));
    fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getByText('Reminders are on')).toBeOnTheScreen());
    expect(calls).toEqual(['native prompt']);
    expect(screen.queryByText(PRIMER_TITLE)).toBeNull();
  });

  it('after a denial shows the manual alternative, and never the primer again, even after a remount', async () => {
    const storage = memoryStorage();
    const first = gatewayFor('denied');
    const view = await renderKit(
      <PermissionGate kind="notifications" gateway={first.gateway} storage={storage}>
        <Text>Reminders are on</Text>
      </PermissionGate>,
    );
    await waitFor(() => screen.getByRole('button', { name: 'Continue' }));
    fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getByRole('header', { name: MANUAL_TITLE })).toBeOnTheScreen());
    expect(first.gateway.request).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(PRIMER_TITLE)).toBeNull();
    view.unmount();

    // The member comes back to the screen later: the system would still ask, but the app does not.
    const second = gatewayFor('granted');
    await renderKit(
      <PermissionGate kind="notifications" gateway={second.gateway} storage={storage}>
        <Text>Reminders are on</Text>
      </PermissionGate>,
    );
    await waitFor(() => expect(screen.getByRole('header', { name: MANUAL_TITLE })).toBeOnTheScreen());
    await settle();
    expect(words().join(' ')).not.toContain(PRIMER_TITLE);
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(second.gateway.request).not.toHaveBeenCalled();
    expect(screen.queryByText('Reminders are on')).toBeNull();
  });

  it('keeps the manual way in front: extra content shows, and Settings opens on request', async () => {
    const storage = memoryStorage();
    const { gateway } = gatewayFor('denied');
    await renderKit(
      <PermissionGate
        kind="camera"
        gateway={gateway}
        storage={storage}
        manual={<Text>Search for a food</Text>}
      >
        <Text>Camera is ready</Text>
      </PermissionGate>,
    );
    await waitFor(() => screen.getByRole('button', { name: 'Continue' }));
    fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getByText('Search for a food')).toBeOnTheScreen());
    expect(screen.queryByText('Camera is ready')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(gateway.openSettings).toHaveBeenCalledTimes(1);
  });

  it('"Not now" goes to the manual alternative without asking the system', async () => {
    const { gateway } = gatewayFor('granted');
    await renderKit(
      <PermissionGate kind="photos" gateway={gateway} storage={memoryStorage()}>
        <Text>Photos are ready</Text>
      </PermissionGate>,
    );
    await waitFor(() => screen.getByRole('button', { name: 'Not now' }));
    fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.getByRole('header', { name: 'Photos are off' })).toBeOnTheScreen());
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('shows the content straight away when the system already allows it', async () => {
    const { gateway } = gatewayFor('granted');
    gateway.check.mockResolvedValue('granted');
    await renderKit(
      <PermissionGate kind="notifications" gateway={gateway} storage={memoryStorage()}>
        <Text>Reminders are on</Text>
      </PermissionGate>,
    );
    await waitFor(() => expect(screen.getByText('Reminders are on')).toBeOnTheScreen());
    expect(screen.queryByText(PRIMER_TITLE)).toBeNull();
  });
});
