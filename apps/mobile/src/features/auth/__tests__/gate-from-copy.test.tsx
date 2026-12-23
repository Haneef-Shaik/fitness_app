import { act, screen } from '@testing-library/react-native';
import { useContext, useEffect } from 'react';
import { AppState, Text } from 'react-native';
import { AdmissionContext, type Admission } from '@/data/admission';
import { noteRemoval } from '@/data/copy-removals';
import { createErasurePending } from '../erasure-pending';
import { OnboardingGate } from '../OnboardingGate';
import { discardAccountSnapshot } from '../snapshot-prefetch';
import { CONFIRMED_MAX_AGE_MS, createFirstRun } from '../first-run';
import { OWNER, memoryStore, renderThemed, settle } from './support';

// G19.cold: an account the server admitted recently opens from this phone's own record, and the server is asked behind the screen.
// The gate, the first-run record and the account actions are real; the server call, the device store and the cache are fakes.

const OTHER = '00000000-0000-4000-8000-000000000002';
const mockLook = jest.fn();
const mockAccess = jest.fn();
const mockDevice = memoryStore();
const mockForgetCalls: string[] = [];

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  supabase: null,
  requireBackend: () => ({}),
}));
jest.mock('@/features/settings/push-device', () => ({ releasePushDevice: async () => {} }));
jest.mock('../device-store', () => ({
  deviceStore: {
    getItem: (key: string) => mockDevice.getItem(key),
    setItem: (key: string, value: string) => mockDevice.setItem(key, value),
    removeItem: (key: string) => mockDevice.removeItem(key),
  },
}));
jest.mock('@/data/cache', () => ({
  openCache: async (userId: string) => {
    mockForgetCalls.push(userId);
    return {
      read: async () => null,
      close: async () => {},
      park: async () => 0,
      clear: async () => {},
    };
  },
}));
jest.mock('../onboarding-api', () => ({
  loadAccountSnapshot: (...args: unknown[]) => mockLook(...args),
}));
jest.mock('@/shell/access', () => ({
  ...jest.requireActual<typeof import('@/shell/access')>('@/shell/access'),
  loadGymAccess: (id: string) => mockAccess(id),
}));

const record = createFirstRun(mockDevice);
const session = (id = OWNER, confirmed: string | null = '2026-12-01T00:00:00Z') =>
  ({ user: { id, email_confirmed_at: confirmed } }) as never;
const snapshot = (accountStatus = 'active', setupStep: string | null = 'done') => ({
  state: {
    session: { userId: OWNER, emailVerified: true },
    accountStatus,
    profile: setupStep === null ? null : { setupStep },
  },
  answers: {},
  displayName: 'Arjun',
  dateOfBirth: '1990-01-01',
});
/** A server answer the test gives when it chooses. */
function held() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  mockLook.mockReturnValueOnce(promise);
  return {
    reject,
    answer: async (value: unknown) => {
      await act(async () => resolve(value));
      await settle();
    },
    fail: async (error: unknown) => {
      await act(async () => reject(error));
      await settle();
    },
  };
}
const OFFLINE = Object.assign(new Error('Network request failed'), { status: 0 });

let mounts = 0;
let unmounts = 0;
let admission: Admission | null = null;
function Home() {
  const held = useContext(AdmissionContext);
  useEffect(() => {
    admission = held;
  }, [held]);
  useEffect(() => {
    mounts += 1;
    return () => {
      unmounts += 1;
    };
  }, []);
  return <Text>Member home</Text>;
}
const onRefused = jest.fn();
let appState: ((state: string) => void)[] = [];

async function open(sess = session()) {
  const view = await renderThemed(
    <OnboardingGate session={sess} onRefused={onRefused}>
      <Home />
    </OnboardingGate>,
  );
  await settle();
  return view;
}
const home = () => screen.queryByText('Member home');
const confirmed = () => record.confirmedRecently(OWNER);

beforeEach(async () => {
  mounts = 0;
  unmounts = 0;
  admission = null;
  appState = [];
  mockLook.mockReset();
  mockAccess.mockReset();
  mockAccess.mockResolvedValue({ roles: new Map(), linked: new Map() });
  mockDevice.kept.clear();
  mockForgetCalls.length = 0;
  onRefused.mockClear();
  discardAccountSnapshot();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appState.push(listener as (state: string) => void);
    return { remove: () => {} } as never;
  });
  await record.markAdmitted(OWNER);
});
afterEach(() => jest.restoreAllMocks());

describe('opening from this phone before the server answers', () => {
  it('opens an account admitted recently while the server has not answered', async () => {
    held();
    await open();
    expect(home()).toBeTruthy();
  });

  it('waits for the server when this phone never admitted the account', async () => {
    mockDevice.kept.clear();
    held();
    await open();
    expect(home()).toBeNull();
  });

  it('waits for the server when the admission is older than the maximum age', async () => {
    await record.markAdmitted(OWNER, () => Date.now() - CONFIRMED_MAX_AGE_MS - 1000);
    held();
    await open();
    expect(home()).toBeNull();
  });

  it('never opens one account on another account’s record', async () => {
    held();
    await open(session(OTHER));
    expect(home()).toBeNull();
  });

  it('waits for the server for a sign-in that is not verified', async () => {
    held();
    await open(session(OWNER, null));
    expect(home()).toBeNull();
  });

  it('waits for the server for an account it refused', async () => {
    await record.markRefused(OWNER);
    held();
    await open();
    expect(home()).toBeNull();
  });
});

describe('the server’s answer behind the screen', () => {
  it('confirms without mounting the app again', async () => {
    await record.markAdmitted(OWNER, () => Date.now() - 60_000);
    const before = mockDevice.kept.get(`fitlog.firstrun.${OWNER}.confirmed`);
    const server = held();
    await open();
    await server.answer(snapshot());
    expect(home()).toBeTruthy();
    expect([mounts, unmounts]).toEqual([1, 0]);
    expect(mockDevice.kept.get(`fitlog.firstrun.${OWNER}.confirmed`)).not.toBe(before);
  });

  it('closes the app and takes the admission back when the account is at a setup step', async () => {
    const server = held();
    await open();
    await server.answer(snapshot('active', 'units'));
    expect(home()).toBeNull();
    expect(await confirmed()).toBe(false);
  });

  it.each(['disabled', 'deletion_pending'])(
    'refuses a %s account through the session, which closes the store before anything is cleared',
    async (status) => {
      const server = held();
      await open();
      await server.answer(snapshot(status));
      expect(onRefused).toHaveBeenCalledWith(OWNER, false);
      expect(mockForgetCalls).toEqual([]);
    },
  );

  it.each([
    [{ status: 403, code: '42501', message: 'banned' }, false],
    [{ status: 400, code: 'user_not_found', message: 'gone' }, true],
  ])('refuses on a refusal of the server (%o)', async (failure, erased) => {
    const server = held();
    await open();
    await server.fail(failure);
    expect(onRefused).toHaveBeenCalledWith(OWNER, erased);
  });

  it('closes the app and drops the admission on an answer that is an error, such as an expired token', async () => {
    const server = held();
    await open();
    await server.fail({ status: 401, code: 'PGRST301', message: 'JWT expired' });
    expect(home()).toBeNull();
    expect(await confirmed()).toBe(false);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('keeps the app open when the server cannot be reached, and asks again when the app returns', async () => {
    const first = held();
    await open();
    await first.fail(OFFLINE);
    expect(home()).toBeTruthy();
    const second = held();
    await act(async () => appState.forEach((listener) => listener('active')));
    await second.answer(snapshot('disabled'));
    expect(onRefused).toHaveBeenCalledWith(OWNER, false);
  });

  it('asks again on a timer when the server cannot be reached', async () => {
    jest.useFakeTimers();
    try {
      const first = held();
      mockLook.mockRejectedValue(OFFLINE);
      await renderThemed(
        <OnboardingGate session={session()} onRefused={onRefused}>
          <Home />
        </OnboardingGate>,
      );
      await act(async () => jest.advanceTimersByTimeAsync(0));
      // The record is read before the look fails, as it is on a phone: the app is already open.
      await act(async () => {
        first.reject(OFFLINE);
        await jest.advanceTimersByTimeAsync(0);
      });
      const asked = mockLook.mock.calls.length;
      await act(async () => jest.advanceTimersByTimeAsync(5_000));
      expect(mockLook.mock.calls.length).toBe(asked + 1);
      expect(home()).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps a staff start open when the roles cannot be read at a setup step', async () => {
    await record.markStaffSkip(OWNER);
    mockAccess.mockRejectedValue(new Error('no roles'));
    const server = held();
    await open();
    await server.answer(snapshot('active', 'units'));
    expect(home()).toBeTruthy();
  });

  it('does not put the admission back once the account’s copies were removed', async () => {
    const server = held();
    await open();
    await record.unmarkAdmitted(OWNER);
    noteRemoval(OWNER);
    await server.answer(snapshot());
    expect(await confirmed()).toBe(false);
    // Nor the marker an offline start reads.
    expect(await record.wasAdmitted(OWNER)).toBe(false);
  });
});

describe('nothing queued leaves until the server has admitted the account', () => {
  const state = () => {
    const seen = { value: 'held' };
    void admission!.settled().then(
      () => (seen.value = 'admitted'),
      () => (seen.value = 'refused'),
    );
    return seen;
  };

  it('holds until the answer, then lets it go', async () => {
    const server = held();
    await open();
    const seen = state();
    await settle();
    expect(seen.value).toBe('held');
    await server.answer(snapshot());
    expect(seen.value).toBe('admitted');
  });

  it.each([
    ['a disabled account', (s: ReturnType<typeof held>) => s.answer(snapshot('disabled'))],
    ['a setup step', (s: ReturnType<typeof held>) => s.answer(snapshot('active', 'units'))],
    ['no network', (s: ReturnType<typeof held>) => s.fail(OFFLINE)],
  ])('fails the wait, so the store can close, on %s', async (_name, act_) => {
    const server = held();
    await open();
    const seen = state();
    await act_(server);
    expect(seen.value).toBe('refused');
  });

  it('holds nothing for an account that waited for the server', async () => {
    mockDevice.kept.clear();
    mockLook.mockResolvedValue(snapshot());
    await open();
    expect(home()).toBeTruthy();
    expect(admission).toBeNull();
  });
});

describe('an open app and an answer that is not about this account', () => {
  it.each([429, 500, 503])('stays open on a %s and asks again', async (status) => {
    const server = held();
    await open();
    await server.fail({ status, code: '', message: 'busy' });
    expect(home()).toBeTruthy();
    expect(await confirmed()).toBe(true);
  });

  it('refreshes the admission although the kept links were cleared meanwhile', async () => {
    await record.markAdmitted(OWNER, () => Date.now() - 60_000);
    const before = mockDevice.kept.get(`fitlog.firstrun.${OWNER}.confirmed`);
    const server = held();
    await open();
    noteRemoval(OWNER, 'links');
    await server.answer(snapshot());
    expect(mockDevice.kept.get(`fitlog.firstrun.${OWNER}.confirmed`)).not.toBe(before);
  });

  it('asks again when a staff start cannot read its roles', async () => {
    await record.markStaffSkip(OWNER);
    mockAccess.mockRejectedValue(new Error('no roles'));
    const server = held();
    await open();
    await server.answer(snapshot('active', 'units'));
    const asked = mockLook.mock.calls.length;
    mockLook.mockResolvedValue(snapshot('disabled'));
    await act(async () => appState.forEach((listener) => listener('active')));
    await settle();
    expect(mockLook.mock.calls.length).toBe(asked + 1);
    expect(onRefused).toHaveBeenCalled();
  });
});

describe('the server answering before the phone’s record is read', () => {
  function slowRecord() {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => (release = resolve));
    const read = mockDevice.getItem;
    jest.spyOn(mockDevice, 'getItem').mockImplementation(async (key: string) => {
      await wait;
      return read(key);
    });
    return () => act(async () => release());
  }

  it('the record does not reopen an app the server refused', async () => {
    const release = slowRecord();
    mockLook.mockRejectedValue({ status: 401, code: 'PGRST301', message: 'JWT expired' });
    await open();
    await release();
    await settle();
    expect(home()).toBeNull();
  });

  it('nor one whose copies were removed while it was read', async () => {
    const release = slowRecord();
    held();
    await open();
    noteRemoval(OWNER);
    await release();
    await settle();
    expect(home()).toBeNull();
  });
});

describe('the erasure record (PL-11) and the open app', () => {
  const pending = createErasurePending(mockDevice);
  const listed = async () => (await pending.list()).map((entry) => entry.id);
  beforeEach(async () => {
    await pending.add(OWNER, {});
  });

  it('an active answer drops an old record, though a staff start cannot read its roles', async () => {
    await record.markStaffSkip(OWNER);
    mockAccess.mockRejectedValue(new Error('no roles'));
    const server = held();
    await open();
    await server.answer(snapshot('active', 'units'));
    expect(await listed()).toEqual([]);
  });

  it('an account read as active with no profile keeps its record', async () => {
    const server = held();
    await open();
    await server.answer(snapshot('active', null));
    expect(await listed()).toEqual([OWNER]);
  });

  it('an answer that arrives after the copies were removed keeps the record', async () => {
    const server = held();
    await open();
    noteRemoval(OWNER);
    await server.answer(snapshot());
    expect(await listed()).toEqual([OWNER]);
  });
});

describe('an open app with nobody to tell', () => {
  it('still closes on a refusal of the server, and forgets the account', async () => {
    const server = held();
    await renderThemed(
      <OnboardingGate session={session()}>
        <Home />
      </OnboardingGate>,
    );
    await settle();
    expect(home()).toBeTruthy();
    await server.fail({ status: 403, code: '42501', message: 'permission denied' });
    expect(home()).toBeNull();
    expect(await record.wasRefused(OWNER)).toBe(true);
  });
});

describe('a refusal that lands while the gate is writing the admission', () => {
  it('keeps its marker', async () => {
    const server = held();
    await open();
    const write = mockDevice.setItem.bind(mockDevice);
    let refused: Promise<void> | null = null;
    jest.spyOn(mockDevice, 'setItem').mockImplementation((key, value) => {
      const written = write(key, value);
      if (key.endsWith('.activated') && !refused) {
        noteRemoval(OWNER);
        refused = record.markRefused(OWNER);
      }
      return written;
    });
    await server.answer(snapshot());
    await refused;
    expect(await record.wasRefused(OWNER)).toBe(true);
  });
});
