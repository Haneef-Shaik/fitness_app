/** SC-6: the settings calls parse every answer and turn every failure into a kind, never server text. */
import {
  SettingsFailure,
  deletionPreview,
  failureKind,
  getExport,
  getExportFile,
  latestConsent,
  listExports,
  hermesTimestamps,
  listSessions,
  loadPreferences,
  reauthenticate,
  requestDeletion,
  requestExport,
  revokeSession,
  savePreferences,
  signOutOtherDevices,
  type Backend,
} from '../account-api';

jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({}) }));

const ID = '00000000-0000-4000-8000-000000000001';
const JOB = {
  jobId: ID,
  kind: 'account.export',
  status: 'queued',
  requestedAt: '2026-12-12T10:00:00.000Z',
  dueBy: '2026-12-13T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
  exportId: null,
  expiresAt: null,
};

function backend(answer: { data?: unknown; error?: unknown }) {
  const rpc = jest.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }));
  const answered = async () => ({ data: answer.data ?? null, error: answer.error ?? null });
  const query: Record<string, jest.Mock> = {};
  Object.assign(query, {
    select: jest.fn(() => query),
    eq: jest.fn(() => query),
    order: jest.fn(() => query),
    limit: jest.fn(answered),
    maybeSingle: jest.fn(answered),
  });
  const auth = {
    signOut: jest.fn(async () => ({ error: answer.error ?? null })),
    signInWithPassword: jest.fn(async () => ({ error: answer.error ?? null })),
  };
  return { rpc, from: jest.fn(() => query), auth, query } as unknown as Backend & {
    rpc: jest.Mock;
    query: typeof query;
    auth: typeof auth;
  };
}

const kindOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SettingsFailure);
    return (error as SettingsFailure).kind;
  }
  throw new Error('expected a failure');
};

describe('failureKind', () => {
  it.each([
    [
      { code: '42501', message: 'Reauthentication required: sign in again to delete your account' },
      'reauth',
    ],
    [{ code: '42501', message: 'Active account required' }, 'denied'],
    [{ code: 'PT409', message: 'Transfer ownership of your gym, or close it' }, 'soleOwner'],
    [{ code: 'PT409', message: 'Operation ID already used' }, 'unknown'],
    [{ code: 'PT410', message: 'This export has expired' }, 'expired'],
    [{ code: 'PT404', message: 'Export not found' }, 'notFound'],
    [{ code: '22023', message: 'Invalid preferences' }, 'invalid'],
    [new TypeError('Network request failed'), 'offline'],
    [{ status: 0, message: 'x' }, 'offline'],
    ['boom', 'unknown'],
    [null, 'unknown'],
  ])('%j is %s', (error, kind) => {
    expect(failureKind(error)).toBe(kind);
  });
});

describe('preferences', () => {
  it('reads the saved preferences and drops keys this build does not know', async () => {
    const b = backend({ data: { preferences: { restSeconds: 120, haptics: false, laterKey: 1 } } });
    await expect(loadPreferences(b)).resolves.toEqual({ restSeconds: 120, haptics: false });
  });

  it('a missing profile row is not found', async () => {
    expect(await kindOf(loadPreferences(backend({ data: null })))).toBe('notFound');
  });

  it('a malformed preference is refused rather than shown', async () => {
    expect(
      await kindOf(loadPreferences(backend({ data: { preferences: { restSeconds: -1 } } }))),
    ).toBe('unknown');
  });

  it('saves through update_preferences_v1 and returns what the server kept', async () => {
    const b = backend({
      data: { preferences: { haptics: true, notifications: { restTimer: false } } },
    });
    await expect(savePreferences({ haptics: true }, b)).resolves.toEqual({
      haptics: true,
      notifications: { restTimer: false },
    });
    expect(b.rpc).toHaveBeenCalledWith('update_preferences_v1', { p: { haptics: true } });
  });

  it('a refused save is invalid, never the server words', async () => {
    const b = backend({ error: { code: '22023', message: 'Invalid preferences' } });
    expect(await kindOf(savePreferences({ haptics: true }, b))).toBe('invalid');
  });

  it('a thrown network failure is offline', async () => {
    const b = backend({});
    b.rpc.mockRejectedValueOnce(new TypeError('Network request failed'));
    expect(await kindOf(savePreferences({ haptics: true }, b))).toBe('offline');
  });
});

describe('the RPC call', () => {
  it('calls rpc as a method of the client, as supabase-js needs (it reads this.rest)', async () => {
    const client = {
      rest: { answer: [] as unknown[] },
      rpc(this: { rest: { answer: unknown[] } }, name: string) {
        return Promise.resolve({
          data: name === 'account_exports_v1' ? this.rest.answer : null,
          error: null,
        });
      },
    };
    await expect(listExports(client as unknown as Backend)).resolves.toEqual([]);
  });

  it('hands every answer on with Postgres microseconds already cut, ready for Hermes', async () => {
    const b = backend({ data: [{ ...JOB, requestedAt: '2026-12-11T23:30:31.780933+00:00' }] });
    const [job] = await listExports(b);
    expect(job!.requestedAt).toBe('2026-12-11T23:30:31.780+00:00');
  });

  it('hands an export file over exactly as the server sent it: the member’s own data keeps its microseconds', async () => {
    const content = [{ created_at: '2026-12-11 23:30:31.780933+05:30', note: 'leg day' }];
    const b = backend({ data: { name: 'meals.json', content, sha256: 'ab' } });
    const file = await getExportFile(ID, 'meals.json', b);
    expect(file.content).toEqual(content);
  });

  it('turns a client that throws on the call itself into a failure kind, not a raw error', async () => {
    const client = {
      rpc() {
        throw new TypeError("Cannot read property 'rest' of undefined");
      },
    };
    await expect(kindOf(listExports(client as unknown as Backend))).resolves.toBe('unknown');
  });
});

describe('hermesTimestamps', () => {
  it('cuts Postgres microseconds to milliseconds, which the phone’s JS engine (Hermes) cannot parse, everywhere in an answer', () => {
    expect(
      hermesTimestamps({
        at: '2026-12-11T23:30:31.780933+00:00',
        list: [{ due: '2026-12-11 23:30:31.7809+05:30' }],
        plain: '2026-12-11',
        name: 'meals.json',
        n: 3,
        none: null,
      }),
    ).toEqual({
      at: '2026-12-11T23:30:31.780+00:00',
      list: [{ due: '2026-12-11T23:30:31.780+05:30' }],
      plain: '2026-12-11',
      name: 'meals.json',
      n: 3,
      none: null,
    });
  });

  it('also writes the forms a text cast gives in full ISO form: short offsets, no fraction, short fractions', () => {
    expect(
      hermesTimestamps([
        '2026-12-12 02:29:01.123456+00',
        '2026-12-12 02:29:01.123456+0530',
        '2026-12-12 02:29:01+00:00',
        '2026-12-12T02:29:01.5Z',
        '2026-12-12T02:29:01.12-03:00',
      ]),
    ).toEqual([
      '2026-12-12T02:29:01.123+00:00',
      '2026-12-12T02:29:01.123+05:30',
      '2026-12-12T02:29:01+00:00',
      '2026-12-12T02:29:01.500Z',
      '2026-12-12T02:29:01.120-03:00',
    ]);
  });

  it('a device whose sign-in time cannot be read is a failure kind, not a raw RangeError', async () => {
    const row = {
      id: ID,
      created_at: 'yesterday',
      refreshed_at: null,
      user_agent: null,
      current: false,
    };
    await expect(kindOf(listSessions(backend({ data: [row] })))).resolves.toBe('unknown');
  });
});

describe('sessions', () => {
  it('maps my_sessions_v1 rows to the domain shape', async () => {
    const b = backend({
      data: [
        {
          id: ID,
          created_at: '2026-12-12T10:00:00+00:00',
          refreshed_at: null,
          user_agent: 'okhttp',
          current: true,
        },
      ],
    });
    await expect(listSessions(b)).resolves.toEqual([
      {
        id: ID,
        createdAt: '2026-12-12T10:00:00.000Z',
        refreshedAt: null,
        userAgent: 'okhttp',
        current: true,
      },
    ]);
  });

  it('revokes one session and refuses an answer that is not true', async () => {
    const b = backend({ data: true });
    await revokeSession(ID, b);
    expect(b.rpc).toHaveBeenCalledWith('revoke_session_v1', { p_session: ID });
    expect(await kindOf(revokeSession(ID, backend({ data: false })))).toBe('notFound');
  });

  it('signs out the other devices only', async () => {
    const b = backend({});
    await signOutOtherDevices(b);
    expect(b.auth.signOut).toHaveBeenCalledWith({ scope: 'others' });
    expect(await kindOf(signOutOtherDevices(backend({ error: { status: 0 } })))).toBe('offline');
  });
});

describe('consent', () => {
  it('reads the latest decision for a purpose, newest first', async () => {
    const b = backend({
      data: [
        {
          id: ID,
          purpose: 'ai_processing',
          version: 'v1',
          decision: 'withdrawn',
          source: 'settings',
          recorded_at: '2026-12-12T10:00:00+00:00',
        },
      ],
    });
    await expect(latestConsent('ai_processing', b)).resolves.toMatchObject({
      decision: 'withdrawn',
    });
    expect(b.query.eq).toHaveBeenCalledWith('purpose', 'ai_processing');
    expect(b.query.order).toHaveBeenCalledWith('recorded_at', { ascending: false });
  });

  it('no decision is null', async () => {
    await expect(latestConsent('ai_processing', backend({ data: [] }))).resolves.toBeNull();
  });
});

describe('exports', () => {
  it('lists and requests exports with the operation id', async () => {
    await expect(listExports(backend({ data: [JOB] }))).resolves.toEqual([JOB]);
    const b = backend({ data: JOB });
    await expect(requestExport(ID, b)).resolves.toEqual(JOB);
    expect(b.rpc).toHaveBeenCalledWith('account_export_request_v1', { p_operation_id: ID });
  });

  it('an unknown job status is refused', async () => {
    expect(await kindOf(listExports(backend({ data: [{ ...JOB, status: 'lost' }] })))).toBe(
      'unknown',
    );
  });

  it('reads a bundle and a file; an expired file is expired', async () => {
    const bundle = {
      exportId: ID,
      status: 'ready',
      createdAt: JOB.requestedAt,
      expiresAt: JOB.dueBy,
      manifest: { entities: [{ entity: 'meals', file: 'meals.json', rows: 2, sha256: 'ab' }] },
      files: ['meals.json'],
    };
    await expect(getExport(ID, backend({ data: bundle }))).resolves.toMatchObject({
      status: 'ready',
    });
    const b = backend({ data: { name: 'meals.json', content: [], sha256: 'ab' } });
    await expect(getExportFile(ID, 'meals.json', b)).resolves.toMatchObject({ name: 'meals.json' });
    expect(b.rpc).toHaveBeenCalledWith('account_export_file_v1', {
      p_export: ID,
      p_file: 'meals.json',
    });
    expect(
      await kindOf(
        getExportFile(ID, 'meals.json', backend({ error: { code: 'PT410', message: 'expired' } })),
      ),
    ).toBe('expired');
  });
});

describe('deletion', () => {
  const preview = {
    reauthenticationRequired: false,
    soleOwnerGyms: [],
    staffRoles: 0,
    linkedGymCards: 0,
    activeExports: 0,
    photos: 0,
    subscription: 'none',
    erasureDays: 30,
    consequences: ['sign_out_everywhere'],
  };

  it('parses the preview', async () => {
    await expect(deletionPreview(backend({ data: preview }))).resolves.toEqual(preview);
  });

  it('requests deletion as confirmed, from the app, with the operation id', async () => {
    const b = backend({
      data: {
        requestId: ID,
        status: 'in_progress',
        requestedAt: JOB.requestedAt,
        dueBy: JOB.dueBy,
        completedAt: null,
      },
    });
    await expect(requestDeletion(ID, b)).resolves.toMatchObject({ requestId: ID });
    expect(b.rpc).toHaveBeenCalledWith('account_deletion_request_v1', {
      p_operation_id: ID,
      p_confirmed: true,
      p_source: 'app',
    });
  });

  it('a stale sign-in is reauth and a sole owner is soleOwner', async () => {
    expect(
      await kindOf(
        requestDeletion(
          ID,
          backend({
            error: { code: '42501', message: 'Reauthentication required: sign in again' },
          }),
        ),
      ),
    ).toBe('reauth');
    expect(
      await kindOf(
        requestDeletion(
          ID,
          backend({ error: { code: 'PT409', message: 'Transfer ownership of your gym' } }),
        ),
      ),
    ).toBe('soleOwner');
  });

  it('reauthenticates with the password; a wrong password is invalid', async () => {
    const b = backend({});
    await reauthenticate('a@example.test', 'correct horse battery', b);
    expect(b.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'a@example.test',
      password: 'correct horse battery',
    });
    expect(
      await kindOf(
        reauthenticate(
          'a@example.test',
          'x',
          backend({ error: { code: 'invalid_credentials', status: 400 } }),
        ),
      ),
    ).toBe('invalid');
  });
});

describe('currentIdentity', () => {
  const { currentIdentity, sendOwnCode, signOutThisDevice, verifyOwnCode } = jest.requireActual(
    '../account-api',
  ) as typeof import('../account-api');
  const withUser = (user: unknown, error: unknown = null) =>
    ({ auth: { getUser: jest.fn(async () => ({ data: { user }, error })) } }) as unknown as Backend;

  it('reads email, verification and whether a password exists, and no phone number', async () => {
    await expect(
      currentIdentity(
        withUser({
          email: 'a@example.test',
          email_confirmed_at: '2026-12-01T00:00:00Z',
          phone: '919845024521',
          phone_confirmed_at: null,
          identities: [{ provider: 'email' }, { provider: 'google' }],
          app_metadata: { provider: 'email' },
        }),
      ),
    ).resolves.toEqual({
      email: 'a@example.test',
      emailVerified: true,
      hasPassword: true,
      provider: 'email',
      providers: ['email', 'google'],
    });
  });

  it('an account with only a provider identity has no password', async () => {
    await expect(
      currentIdentity(
        withUser({
          email: 'g@example.test',
          identities: [{ provider: 'google' }],
          app_metadata: { provider: 'google' },
        }),
      ),
    ).resolves.toMatchObject({
      hasPassword: false,
      provider: 'google',
      emailVerified: false,
    });
  });

  it('no user is denied and a failed read keeps its kind', async () => {
    expect(await kindOf(currentIdentity(withUser(null)))).toBe('denied');
    expect(await kindOf(currentIdentity(withUser(null, { status: 0 })))).toBe('offline');
  });

  const member = (stored: unknown, error: unknown = null) => {
    const rpc = jest.fn(async () => ({ data: stored, error }));
    const getUser = jest.fn(async () => ({
      data: { user: { email: 'a@example.test', identities: [{ provider: 'email' }] } },
      error: null,
    }));
    return { rpc, auth: { getUser } } as unknown as Backend & { rpc: jest.Mock };
  };

  it('an email account with no stored password is told apart, so no screen asks for one', async () => {
    const backend = member(false);
    await expect(currentIdentity(backend)).resolves.toMatchObject({
      hasPassword: false,
      passwordMissing: true,
    });
    expect(backend.rpc).toHaveBeenCalledWith('account_password_set_v1');
  });

  it.each([
    ['a stored password', true, null],
    ['a server without the call', null, { code: 'PGRST202' }],
    ['an answer that is not yes or no', 'no', null],
  ])('%s leaves the account as one with a password', async (_name, stored, error) => {
    const identity = await currentIdentity(member(stored, error));
    expect(identity.hasPassword).toBe(true);
    expect(identity.passwordMissing).toBeUndefined();
  });

  it('a code to the account’s own address is asked for without creating an account', async () => {
    const signInWithOtp = jest.fn(async () => ({ error: null }));
    await sendOwnCode('a@example.test', { auth: { signInWithOtp } } as unknown as Backend);
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'a@example.test',
      options: { shouldCreateUser: false },
    });
  });

  it('the code is checked with Auth; a wrong or old one is invalid', async () => {
    const answers = (error: unknown) =>
      ({ auth: { verifyOtp: jest.fn(async () => ({ error })) } }) as unknown as Backend;
    const good = answers(null);
    await verifyOwnCode('a@example.test', '12345678', good);
    expect(good.auth.verifyOtp).toHaveBeenCalledWith({
      email: 'a@example.test',
      token: '12345678',
      type: 'email',
    });
    const wrong = answers({ code: 'otp_expired', status: 403 });
    expect(await kindOf(verifyOwnCode('a@example.test', '00000000', wrong))).toBe('invalid');
    const down = answers({ status: 0, message: 'fetch failed' });
    expect(await kindOf(verifyOwnCode('a@example.test', '00000000', down))).toBe('offline');
    const send = { auth: { signInWithOtp: jest.fn(async () => ({ error: { status: 0 } })) } };
    expect(await kindOf(sendOwnCode('a@example.test', send as unknown as Backend))).toBe('offline');
  });

  it('signs out on this phone only', async () => {
    const b = backend({});
    await signOutThisDevice(b);
    expect(b.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
});

describe('loadNotices', () => {
  const { loadNotices } = jest.requireActual('../account-api') as typeof import('../account-api');
  it('pairs the newest published versions with the ones this account accepted', async () => {
    const rows = [
      { notice: 'terms', version: 't2', published_at: '2026-12-01T00:00:00Z' },
      { notice: 'privacy', version: 'p1', published_at: '2026-10-17T00:00:00Z' },
      { notice: 'terms', version: 't1', published_at: '2026-10-17T00:00:00Z' },
    ];
    const notices: Record<string, jest.Mock> = {};
    Object.assign(notices, {
      select: jest.fn(() => notices),
      order: jest.fn(async () => ({ data: rows, error: null })),
    });
    const profiles: Record<string, jest.Mock> = {};
    Object.assign(profiles, {
      select: jest.fn(() => profiles),
      maybeSingle: jest.fn(async () => ({
        data: { terms_version: 't1', privacy_version: 'p1' },
        error: null,
      })),
    });
    const b = {
      from: jest.fn((table: string) => (table === 'profiles' ? profiles : notices)),
    } as unknown as Backend;
    await expect(loadNotices(b)).resolves.toEqual({
      current: { terms: 't2', privacy: 'p1' },
      accepted: { terms: 't1', privacy: 'p1' },
    });
  });
});
