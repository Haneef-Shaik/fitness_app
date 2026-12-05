/** PRD §19.3: a primer shows once before the native prompt, and never again after a denial. */
import {
  createPermissionPrimer,
  primerStorageKey,
  type NativeOutcome,
  type PermissionGateway,
  type PermissionKind,
  type PrimerStorage,
} from '../permission-primer';

function memoryStorage(
  initial: Record<string, string> = {},
): PrimerStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
  };
}

function fakeGateway(
  osStatus: 'granted' | 'denied' | 'undetermined',
  outcome: NativeOutcome = 'granted',
): PermissionGateway & { check: jest.Mock; request: jest.Mock; openSettings: jest.Mock } {
  return {
    check: jest.fn(async () => osStatus),
    request: jest.fn(async () => outcome),
    openSettings: jest.fn(async () => {}),
  };
}

const kind: PermissionKind = 'notifications';

describe('permission primer store', () => {
  it('shows the primer first, and does not ask the system until the member accepts', async () => {
    const gateway = fakeGateway('undetermined');
    const primer = createPermissionPrimer({ kind, gateway, storage: memoryStorage() });
    expect(await primer.begin()).toBe('primer');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('asks the system exactly once after the member accepts, and keeps a grant', async () => {
    const storage = memoryStorage();
    const gateway = fakeGateway('undetermined', 'granted');
    const primer = createPermissionPrimer({ kind, gateway, storage });
    await primer.begin();
    expect(await primer.accept()).toBe('granted');
    expect(gateway.request).toHaveBeenCalledTimes(1);
    expect(gateway.request).toHaveBeenCalledWith(kind);
    const again = createPermissionPrimer({ kind, gateway: fakeGateway('granted'), storage });
    expect(await again.begin()).toBe('granted');
  });

  it.each(['denied', 'blocked'] as const)(
    'never shows the primer again after the system said %s',
    async (outcome) => {
      const storage = memoryStorage();
      const first = fakeGateway('undetermined', outcome);
      const primer = createPermissionPrimer({ kind, gateway: first, storage });
      await primer.begin();
      expect(await primer.accept()).toBe('manual');

      // A new launch: a fresh store over the same storage, and the system still undetermined or denied.
      for (const osStatus of ['undetermined', 'denied'] as const) {
        const gateway = fakeGateway(osStatus);
        const remounted = createPermissionPrimer({ kind, gateway, storage });
        expect(await remounted.begin()).toBe('manual');
        expect(await remounted.accept()).toBe('manual');
        expect(gateway.request).not.toHaveBeenCalled();
      }
    },
  );

  it('treats "Not now" as a no: no system prompt now and no primer on any later launch', async () => {
    const storage = memoryStorage();
    const gateway = fakeGateway('undetermined');
    const primer = createPermissionPrimer({ kind, gateway, storage });
    await primer.begin();
    expect(await primer.decline()).toBe('manual');
    expect(gateway.request).not.toHaveBeenCalled();
    const later = createPermissionPrimer({ kind, gateway, storage });
    expect(await later.begin()).toBe('manual');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('shows no primer when the system already allows it', async () => {
    const gateway = fakeGateway('granted');
    const primer = createPermissionPrimer({ kind, gateway, storage: memoryStorage() });
    expect(await primer.begin()).toBe('granted');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('does not prompt when the system has denied it before this app knew (a reinstall)', async () => {
    const gateway = fakeGateway('denied');
    const primer = createPermissionPrimer({ kind, gateway, storage: memoryStorage() });
    expect(await primer.begin()).toBe('manual');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('ignores an accept that did not come from a primer on screen', async () => {
    const gateway = fakeGateway('granted');
    const primer = createPermissionPrimer({ kind, gateway, storage: memoryStorage() });
    await primer.begin();
    expect(await primer.accept()).toBe('granted');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('does not show the primer a second time if the app died during the system prompt', async () => {
    const storage = memoryStorage();
    const dying = fakeGateway('undetermined');
    dying.request.mockImplementation(() => {
      throw new Error('process killed');
    });
    const primer = createPermissionPrimer({ kind, gateway: dying, storage });
    await primer.begin();
    expect(await primer.accept()).toBe('manual');
    const later = createPermissionPrimer({ kind, gateway: fakeGateway('undetermined'), storage });
    expect(await later.begin()).toBe('manual');
  });

  it('treats a prompt that never finished (a saved "prompting") as answered, not as new', async () => {
    const storage = memoryStorage({ [primerStorageKey(kind)]: 'prompting' });
    const gateway = fakeGateway('undetermined');
    const primer = createPermissionPrimer({ kind, gateway, storage });
    expect(await primer.begin()).toBe('manual');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('does not ask the system twice when Continue is pressed twice', async () => {
    const gateway = fakeGateway('undetermined');
    let answer: (outcome: NativeOutcome) => void = () => {};
    gateway.request.mockImplementation(
      () => new Promise<NativeOutcome>((resolve) => (answer = resolve)),
    );
    const primer = createPermissionPrimer({ kind, gateway, storage: memoryStorage() });
    await primer.begin();
    const first = primer.accept();
    const second = primer.accept();
    await new Promise((resolve) => setTimeout(resolve, 0));
    answer('denied');
    expect(await first).toBe('manual');
    expect(await second).toBe('manual');
    expect(gateway.request).toHaveBeenCalledTimes(1);
  });

  it('keeps the answer for this launch when the choice cannot be saved', async () => {
    const storage: PrimerStorage = {
      getItem: async () => null,
      setItem: async () => {
        throw new Error('disk full');
      },
    };
    const denied = createPermissionPrimer({
      kind,
      gateway: fakeGateway('undetermined', 'denied'),
      storage,
    });
    await denied.begin();
    await expect(denied.accept()).resolves.toBe('manual');
    await expect(denied.accept()).resolves.toBe('manual');
    const later = createPermissionPrimer({ kind, gateway: fakeGateway('undetermined'), storage });
    await later.begin();
    await expect(later.decline()).resolves.toBe('manual');
  });

  it('shows the content when the member later allows it in Settings, whatever was saved', async () => {
    const storage = memoryStorage({ [primerStorageKey(kind)]: 'denied' });
    const primer = createPermissionPrimer({ kind, gateway: fakeGateway('granted'), storage });
    expect(await primer.begin()).toBe('granted');
  });

  it('goes to the manual alternative when a saved grant was revoked in Settings', async () => {
    const storage = memoryStorage({ [primerStorageKey(kind)]: 'granted' });
    const gateway = fakeGateway('denied');
    const primer = createPermissionPrimer({ kind, gateway, storage });
    expect(await primer.begin()).toBe('manual');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('falls back to the manual alternative when the permission module cannot say', async () => {
    const gateway = fakeGateway('undetermined');
    gateway.check.mockRejectedValue(new Error('module missing'));
    const primer = createPermissionPrimer({ kind, gateway, storage: memoryStorage() });
    expect(await primer.begin()).toBe('manual');
    expect(gateway.request).not.toHaveBeenCalled();
  });

  it('stays quiet rather than nagging when the saved choice cannot be read', async () => {
    const gateway = fakeGateway('undetermined');
    const storage: PrimerStorage = {
      getItem: async () => {
        throw new Error('disk');
      },
      setItem: async () => {},
    };
    const primer = createPermissionPrimer({ kind, gateway, storage });
    expect(await primer.begin()).toBe('manual');
  });

  it('keeps each permission separate: denying notifications leaves the camera primer', async () => {
    const storage = memoryStorage();
    const notifications = createPermissionPrimer({
      kind: 'notifications',
      gateway: fakeGateway('undetermined', 'denied'),
      storage,
    });
    await notifications.begin();
    await notifications.accept();
    const camera = createPermissionPrimer({
      kind: 'camera',
      gateway: fakeGateway('undetermined'),
      storage,
    });
    expect(await camera.begin()).toBe('primer');
    expect(primerStorageKey('camera')).not.toBe(primerStorageKey('notifications'));
  });

  it('stores only the choice, nothing about the member', async () => {
    const storage = memoryStorage();
    const primer = createPermissionPrimer({
      kind,
      gateway: fakeGateway('undetermined', 'denied'),
      storage,
    });
    await primer.begin();
    await primer.accept();
    expect(storage.data).toEqual({ [primerStorageKey(kind)]: 'denied' });
  });
});
