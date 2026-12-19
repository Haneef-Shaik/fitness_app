import {
  activateMember,
  loadAccountSnapshot,
  loadCurrentNotices,
  saveSetupStep,
} from '../onboarding-api';
import { signOutAndForget } from '../session-actions';
import { isNetworkFailure } from '../auth-rules';
import { OWNER } from './support';
import {
  DEVICE_POSTGREST_UNREACHABLE,
  GATEWAY_502_EMPTY_CODE,
  POSTGREST_REFUSED_READ,
  SERVER_500_WITH_BODY,
} from './real-failures';

const mockClient = {
  rpc: jest.fn(),
  from: jest.fn(),
  auth: { signOut: jest.fn() },
};
const mockDevice = new Map<string, string>();
const mockRetry = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => mockClient,
  get supabase() {
    return mockClient;
  },
}));
jest.mock('../device-store', () => ({
  deviceStore: {
    getItem: async (key: string) => mockDevice.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockDevice.set(key, value);
    },
    removeItem: async (key: string) => {
      mockDevice.delete(key);
    },
  },
}));

const query = (result: object) => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.order = async () => result;
  chain.eq = () => chain;
  chain.retry = mockRetry.mockReturnValue(chain);
  chain.maybeSingle = async () => result;
  return chain;
};

beforeEach(() => {
  mockClient.rpc.mockReset();
  mockClient.from.mockReset();
  mockClient.auth.signOut.mockReset().mockResolvedValue({ error: null });
  mockDevice.clear();
});

describe('loadCurrentNotices', () => {
  it('takes the newest published version of each notice', async () => {
    mockClient.from.mockReturnValue(
      query({
        data: [
          { notice: 'terms', version: 'terms-v2', published_at: '2026-12-01T00:00:00Z' },
          { notice: 'privacy', version: 'privacy-v3', published_at: '2026-11-01T00:00:00Z' },
          { notice: 'terms', version: 'terms-v1', published_at: '2026-10-01T00:00:00Z' },
        ],
        error: null,
      }),
    );
    await expect(loadCurrentNotices()).resolves.toEqual({
      terms: 'terms-v2',
      privacy: 'privacy-v3',
    });
    expect(mockClient.from).toHaveBeenCalledWith('notice_versions');
  });

  it('fails when either notice has no published version, rather than inventing one', async () => {
    mockClient.from.mockReturnValue(
      query({
        data: [{ notice: 'terms', version: 'terms-v2', published_at: '2026-12-01T00:00:00Z' }],
        error: null,
      }),
    );
    await expect(loadCurrentNotices()).rejects.toThrow('No current notices');
  });

  it('rethrows the server error unchanged', async () => {
    const failure = { code: '42501', message: 'denied' };
    mockClient.from.mockReturnValue(query({ data: null, error: failure }));
    await expect(loadCurrentNotices()).rejects.toBe(failure);
  });
});

describe('loadAccountSnapshot', () => {
  const session = { userId: OWNER, emailVerified: true };

  it('reads the status and the saved setup step and answers of an activated account', async () => {
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null });
    mockClient.from.mockReturnValue(
      query({
        data: {
          setup_step: 'goal',
          setup_answers: { experience: { experience: 'new' } },
          display_name: 'Arjun',
          date_of_birth: '1990-01-01',
        },
        error: null,
      }),
    );
    const snapshot = await loadAccountSnapshot(session);
    expect(snapshot.state).toEqual({
      session,
      accountStatus: 'active',
      profile: { setupStep: 'goal' },
    });
    expect(snapshot.answers).toEqual({ experience: { experience: 'new' } });
    expect(snapshot.displayName).toBe('Arjun');
  });

  it('asks the status and the profile at the same time, not one after the other (cold start: one round trip less)', async () => {
    let answerStatus: (value: object) => void = () => {};
    mockClient.rpc.mockReturnValue(
      new Promise((resolve) => {
        answerStatus = resolve;
      }),
    );
    mockClient.from.mockReturnValue(
      query({
        data: { setup_step: 'done', setup_answers: {}, display_name: 'A', date_of_birth: null },
        error: null,
      }),
    );
    const pending = loadAccountSnapshot(session);
    // The status has not answered yet; the profile read must already be on its way.
    await Promise.resolve();
    expect(mockClient.from).toHaveBeenCalledWith('profiles');
    answerStatus({ data: 'active', error: null });
    await expect(pending).resolves.toMatchObject({ state: { accountStatus: 'active' } });
  });

  it('a refused status is the failure even when the profile read fails too, and nothing is left unhandled', async () => {
    mockClient.rpc.mockResolvedValue({ data: null, error: { message: 'revoked' }, status: 401 });
    mockClient.from.mockReturnValue(query({ data: null, error: { message: 'also' }, status: 500 }));
    await expect(loadAccountSnapshot(session)).rejects.toMatchObject({ status: 401 });
  });

  it('an account with no profile row has no setup step and no answers', async () => {
    mockClient.rpc.mockResolvedValue({ data: 'none', error: null });
    mockClient.from.mockReturnValue(query({ data: null, error: null }));
    const snapshot = await loadAccountSnapshot(session);
    expect(snapshot.state.profile).toBeNull();
    expect(snapshot.state.accountStatus).toBe('none');
    expect(snapshot.answers).toEqual({});
  });

  it('refuses a status or a step it does not know, instead of passing it on', async () => {
    mockClient.rpc.mockResolvedValue({ data: 'banana', error: null });
    mockClient.from.mockReturnValue(query({ data: null, error: null }));
    await expect(loadAccountSnapshot(session)).rejects.toThrow();
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null });
    mockClient.from.mockReturnValue(
      query({
        data: { setup_step: 'banana', setup_answers: {}, display_name: 'A', date_of_birth: 'x' },
        error: null,
      }),
    );
    await expect(loadAccountSnapshot(session)).rejects.toThrow();
  });

  it('rethrows an rpc or a read error unchanged', async () => {
    const failure = { code: '500', message: 'x' };
    mockClient.rpc.mockResolvedValue({ data: null, error: failure });
    await expect(loadAccountSnapshot(session)).rejects.toBe(failure);
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null });
    mockClient.from.mockReturnValue(query({ data: null, error: failure }));
    await expect(loadAccountSnapshot(session)).rejects.toBe(failure);
  });

  it('carries the response status onto the failure, so "no HTTP answer" (0) is told from an answer', async () => {
    // supabase-js puts the HTTP status on the response and none on the error object
    mockClient.rpc.mockResolvedValue({
      data: null,
      error: DEVICE_POSTGREST_UNREACHABLE,
      status: 0,
    });
    const unreachable = await loadAccountSnapshot(session).catch((e: unknown) => e);
    expect(unreachable).toMatchObject({ ...DEVICE_POSTGREST_UNREACHABLE, status: 0 });
    expect(isNetworkFailure(unreachable)).toBe(true);
    // the same wrapper with a reply behind it is an answer, even though its code is empty and its text is odd
    mockClient.rpc.mockResolvedValue({ data: null, error: SERVER_500_WITH_BODY, status: 500 });
    const answered = await loadAccountSnapshot(session).catch((e: unknown) => e);
    expect(answered).toMatchObject({ status: 500 });
    expect(isNetworkFailure(answered)).toBe(false);
    mockClient.rpc.mockResolvedValue({
      data: null,
      error: { ...GATEWAY_502_EMPTY_CODE, status: undefined },
      status: 502,
    });
    expect(isNetworkFailure(await loadAccountSnapshot(session).catch((e: unknown) => e))).toBe(
      false,
    );
  });

  it('does the same for a failed read of the profile row', async () => {
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null, status: 200 });
    mockClient.from.mockReturnValue(
      query({ data: null, error: DEVICE_POSTGREST_UNREACHABLE, status: 0 }),
    );
    expect(isNetworkFailure(await loadAccountSnapshot(session).catch((e: unknown) => e))).toBe(
      true,
    );
    mockClient.from.mockReturnValue(
      query({ data: null, error: POSTGREST_REFUSED_READ, status: 403 }),
    );
    expect(isNetworkFailure(await loadAccountSnapshot(session).catch((e: unknown) => e))).toBe(
      false,
    );
  });

  it('the profile read takes its status from its own response, whatever the error text says', async () => {
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null, status: 200 });
    // no answer (status 0) with text no pattern knows: only the status says so
    mockClient.from.mockReturnValue(
      query({ data: null, error: { message: 'something odd', code: '' }, status: 0 }),
    );
    expect(isNetworkFailure(await loadAccountSnapshot(session).catch((e: unknown) => e))).toBe(
      true,
    );
    // an answer (500) whose text looks like a dead network: the status says it was answered
    mockClient.from.mockReturnValue(
      query({ data: null, error: { message: 'fetch failed', code: '' }, status: 500 }),
    );
    expect(isNetworkFailure(await loadAccountSnapshot(session).catch((e: unknown) => e))).toBe(
      false,
    );
  });

  it('reads the profile once: the gate has its own wait, so the read is told not to retry', async () => {
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null, status: 200 });
    mockClient.from.mockReturnValue(query({ data: null, error: null, status: 200 }));
    await loadAccountSnapshot(session);
    expect(mockRetry).toHaveBeenCalledWith(false);
  });

  it('a reply it cannot read is an answer, never "the server could not be reached", even when it quotes a network phrase', async () => {
    mockClient.rpc.mockResolvedValue({ data: 'timed out: fetch failed', error: null, status: 200 });
    const unreadable = await loadAccountSnapshot(session).catch((e: unknown) => e);
    expect(unreadable).toBeInstanceOf(Error);
    expect(unreadable).toMatchObject({ status: 200, message: 'The reply could not be read' });
    expect(isNetworkFailure(unreadable)).toBe(false);
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null, status: 200 });
    mockClient.from.mockReturnValue(
      query({
        data: {
          setup_step: 'fetch failed',
          setup_answers: {},
          display_name: 'A',
          date_of_birth: 'x',
        },
        error: null,
        status: 200,
      }),
    );
    expect(isNetworkFailure(await loadAccountSnapshot(session).catch((e: unknown) => e))).toBe(
      false,
    );
  });

  it('keeps the message of an Error it copies (a thrown Error has a non-enumerable message)', async () => {
    mockClient.rpc.mockResolvedValue({
      data: null,
      error: new Error('You must be at least 18'),
      status: 400,
    });
    const copied = await loadAccountSnapshot(session).catch((e: unknown) => e);
    expect(copied).toBeInstanceOf(Error);
    expect(copied).toMatchObject({ message: 'You must be at least 18', status: 400 });
  });

  it('does not change the error object it was given', async () => {
    const original = { ...DEVICE_POSTGREST_UNREACHABLE };
    mockClient.rpc.mockResolvedValue({ data: null, error: original, status: 0 });
    await loadAccountSnapshot(session).catch(() => undefined);
    expect(original).toEqual(DEVICE_POSTGREST_UNREACHABLE);
    expect('status' in original).toBe(false);
  });
});

describe('activateMember and saveSetupStep', () => {
  it('calls complete_onboarding_v1 with the version-named arguments', async () => {
    mockClient.rpc.mockResolvedValue({ data: {}, error: null });
    await activateMember({
      name: 'Arjun',
      dateOfBirth: '1990-01-01',
      timezone: 'Asia/Kolkata',
      locale: 'hi',
      termsVersion: 'terms-v2',
      privacyVersion: 'privacy-v3',
    });
    expect(mockClient.rpc).toHaveBeenCalledWith('complete_onboarding_v1', {
      p_name: 'Arjun',
      p_dob: '1990-01-01',
      p_timezone: 'Asia/Kolkata',
      p_locale: 'hi',
      p_terms: 'terms-v2',
      p_privacy: 'privacy-v3',
    });
  });

  it('throws the server refusal unchanged', async () => {
    const failure = { code: '22023', message: 'You must be at least 18' };
    mockClient.rpc.mockResolvedValue({ data: null, error: failure });
    await expect(
      activateMember({
        name: 'A',
        dateOfBirth: '2020-01-01',
        timezone: 'UTC',
        locale: 'en',
        termsVersion: 't',
        privacyVersion: 'p',
      }),
    ).rejects.toBe(failure);
  });

  it('saves a step and returns the step the server says is next', async () => {
    mockClient.rpc.mockResolvedValue({ data: { setup_step: 'schedule' }, error: null });
    await expect(saveSetupStep('experience', { experience: 'new' })).resolves.toBe('schedule');
    expect(mockClient.rpc).toHaveBeenCalledWith('save_setup_step_v1', {
      p_step: 'experience',
      p_answers: { experience: 'new' },
    });
  });

  it('the other server calls carry the response status too, so a gateway answer is not shown as "no connection"', async () => {
    const gateway = { message: 'upstream request timed out', code: '' };
    mockClient.rpc.mockResolvedValue({ data: null, error: gateway, status: 504 });
    const activation = {
      name: 'A',
      dateOfBirth: '1990-01-01',
      timezone: 'UTC',
      locale: 'en' as const,
      termsVersion: 't',
      privacyVersion: 'p',
    };
    expect(isNetworkFailure(await activateMember(activation).catch((e: unknown) => e))).toBe(false);
    expect(
      isNetworkFailure(await saveSetupStep('goal', { goal: 'muscle' }).catch((e: unknown) => e)),
    ).toBe(false);
    mockClient.from.mockReturnValue(query({ data: null, error: gateway, status: 504 }));
    expect(isNetworkFailure(await loadCurrentNotices().catch((e: unknown) => e))).toBe(false);
    // and no answer at all is still no answer
    mockClient.rpc.mockResolvedValue({
      data: null,
      error: DEVICE_POSTGREST_UNREACHABLE,
      status: 0,
    });
    expect(isNetworkFailure(await activateMember(activation).catch((e: unknown) => e))).toBe(true);
  });

  it('rejects a reply without a valid step', async () => {
    mockClient.rpc.mockResolvedValue({ data: {}, error: null });
    await expect(saveSetupStep('goal', { goal: 'muscle' })).rejects.toThrow();
  });
});

describe('signOutAndForget', () => {
  it('forgets the eligibility draft and the first-run record on this device, then signs out', async () => {
    mockDevice.set(`fitlog.onboarding.${OWNER}`, '{"name":"A"}');
    mockDevice.set(`fitlog.firstrun.${OWNER}`, 'targets');
    mockDevice.set(`fitlog.firstrun.${OWNER}.activated`, '1');
    await signOutAndForget(OWNER);
    expect(mockDevice.size).toBe(0);
    expect(mockClient.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('still clears the device when the sign-out fails, and reports the failure', async () => {
    mockDevice.set(`fitlog.onboarding.${OWNER}`, '{"name":"A"}');
    const failure = { message: 'offline' };
    mockClient.auth.signOut.mockResolvedValue({ error: failure });
    await expect(signOutAndForget(OWNER)).rejects.toBe(failure);
    expect(mockDevice.size).toBe(0);
  });
});
