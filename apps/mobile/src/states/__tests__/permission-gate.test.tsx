/** L-06: the primer appears once before the native prompt and never again after denial (Done-when box 2). */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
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
  it.each(schemes)(
    'shows the primer before anything else in %s, and no native prompt yet',
    async (scheme) => {
      const { gateway } = gatewayFor('granted');
      await renderKit(
        <PermissionGate kind="notifications" gateway={gateway} storage={memoryStorage()}>
          <Text>Reminders are on</Text>
        </PermissionGate>,
        { scheme },
      );
      await waitFor(() =>
        expect(screen.getByRole('header', { name: PRIMER_TITLE })).toBeOnTheScreen(),
      );
      expect(gateway.request).not.toHaveBeenCalled();
      expect(screen.queryByText('Reminders are on')).toBeNull();
      expect(screen.getByRole('button', { name: 'Continue' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Not now' })).toBeOnTheScreen();
    },
  );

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
    await waitFor(() =>
      expect(screen.getByRole('header', { name: MANUAL_TITLE })).toBeOnTheScreen(),
    );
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
    await waitFor(() =>
      expect(screen.getByRole('header', { name: MANUAL_TITLE })).toBeOnTheScreen(),
    );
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
    await waitFor(() =>
      expect(screen.getByRole('header', { name: 'Photos are off' })).toBeOnTheScreen(),
    );
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it.each([
    ['camera', 'Use the camera to log food?', 'The camera is off'],
    ['photos', 'Add progress photos?', 'Photos are off'],
  ] as const)(
    'does the same for %s: one primer, then never again after a denial',
    async (kind, primer, off) => {
      const storage = memoryStorage();
      const first = gatewayFor('blocked');
      const view = await renderKit(
        <PermissionGate kind={kind} gateway={first.gateway} storage={storage}>
          <Text>ready</Text>
        </PermissionGate>,
      );
      await waitFor(() => expect(screen.getByRole('header', { name: primer })).toBeOnTheScreen());
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      await waitFor(() => expect(screen.getByRole('header', { name: off })).toBeOnTheScreen());
      view.unmount();
      const second = gatewayFor('granted');
      await renderKit(
        <PermissionGate kind={kind} gateway={second.gateway} storage={storage}>
          <Text>ready</Text>
        </PermissionGate>,
      );
      await waitFor(() => expect(screen.getByRole('header', { name: off })).toBeOnTheScreen());
      expect(screen.queryByRole('header', { name: primer })).toBeNull();
      expect(second.gateway.request).not.toHaveBeenCalled();
    },
  );

  it('asks the system once when Continue is pressed twice', async () => {
    const { gateway } = gatewayFor('denied');
    await renderKit(
      <PermissionGate kind="notifications" gateway={gateway} storage={memoryStorage()}>
        <Text>on</Text>
      </PermissionGate>,
    );
    await waitFor(() => screen.getByRole('button', { name: 'Continue' }));
    const button = screen.getByRole('button', { name: 'Continue' });
    fireEvent.press(button);
    fireEvent.press(button);
    await waitFor(() => screen.getByRole('header', { name: MANUAL_TITLE }));
    expect(gateway.request).toHaveBeenCalledTimes(1);
  });

  it('shows the manual alternative, not a blank screen, when the permission module throws', async () => {
    const { gateway } = gatewayFor('granted');
    gateway.check.mockRejectedValue(new Error('module missing'));
    await renderKit(
      <PermissionGate kind="notifications" gateway={gateway} storage={memoryStorage()}>
        <Text>on</Text>
      </PermissionGate>,
    );
    await waitFor(() =>
      expect(screen.getByRole('header', { name: MANUAL_TITLE })).toBeOnTheScreen(),
    );
  });

  it('shows the manual alternative, not the primer, when the saved choice cannot be read', async () => {
    const { gateway } = gatewayFor('granted');
    const storage: PrimerStorage = {
      getItem: async () => {
        throw new Error('disk');
      },
      setItem: async () => {},
    };
    await renderKit(
      <PermissionGate kind="notifications" gateway={gateway} storage={storage}>
        <Text>on</Text>
      </PermissionGate>,
    );
    await waitFor(() =>
      expect(screen.getByRole('header', { name: MANUAL_TITLE })).toBeOnTheScreen(),
    );
    expect(screen.queryByRole('header', { name: PRIMER_TITLE })).toBeNull();
  });

  it('asks the system once even when the caller builds its gateway inline on every render', async () => {
    const request = jest.fn(async () => 'denied' as const);
    const check = jest.fn(async () => 'undetermined' as const);
    const storage = memoryStorage();
    function Host() {
      const [, setTick] = useState(0);
      return (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="again"
            onPress={() => setTick((n) => n + 1)}
          />
          <PermissionGate
            kind="notifications"
            gateway={{ check, request, openSettings: async () => {} }}
            storage={storage}
          >
            <Text>on</Text>
          </PermissionGate>
        </>
      );
    }
    await renderKit(<Host />);
    await waitFor(() => screen.getByRole('button', { name: 'Continue' }));
    fireEvent.press(screen.getByRole('button', { name: 'again' }));
    fireEvent.press(screen.getByRole('button', { name: 'again' }));
    await settle();
    expect(check).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeOnTheScreen();
  });

  it('does not update after it is gone when the primer is still deciding', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { gateway } = gatewayFor('granted');
    const view = await renderKit(
      <PermissionGate kind="notifications" gateway={gateway} storage={memoryStorage()}>
        <Text>on</Text>
      </PermissionGate>,
    );
    view.unmount();
    await settle();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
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
