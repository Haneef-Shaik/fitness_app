import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { resolveDeepLink, type AccessContext, type Source } from '../deep-link';
import { ROUTES, validateRoutes, type RouteRule } from '../routes';
import type { Workspace } from '../workspace';

const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER_GYM = '22222222-2222-4222-8222-222222222222';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const OTHER_MEMBER = '44444444-4444-4444-8444-444444444444';
const HEX_GYM = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const HEX_MEMBER = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
const OTHER_HEX_MEMBER = 'fedcbafe-dcba-4fed-8cba-fedcbafedcba';

const ready = <T>(value: T): Source<T> => ({ status: 'ready', value });
const loading = { status: 'loading' } as const;
const unavailable = { status: 'unavailable' } as const;

const personalWs: Workspace = { kind: 'personal', gym: 'linked' };

const appDir = join(__dirname, '..', '..', 'app');
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}
/** Route files under src/app as URL patterns: groups dropped, layouts and the not-found file skipped. */
function appRoutePatterns(): string[] {
  const patterns = new Set<string>();
  for (const file of walk(appDir)) {
    const rel = relative(appDir, file).replace(/\.(native|web|ios|android)?\.?tsx?$/, '');
    const segments = rel.split('/').filter((part) => !/^\(.*\)$/.test(part));
    const last = segments[segments.length - 1] ?? '';
    if (last === '_layout' || last.startsWith('+')) continue;
    if (last === 'index') segments.pop();
    patterns.add(`/${segments.join('/')}`);
  }
  return [...patterns];
}

function ctx(overrides: Partial<AccessContext> = {}): AccessContext {
  return {
    identity: { userId: 'user-1' },
    current: personalWs,
    gyms: ready({ roles: new Map(), linked: new Map() }),
    consent: ready(new Set()),
    entitlements: ready(new Set()),
    gymPilotEnabled: true,
    ...overrides,
  };
}
const staffCtx = (role: string, overrides: Partial<AccessContext> = {}) =>
  ctx({ gyms: ready({ roles: new Map([[GYM, role]]), linked: new Map() }), ...overrides });
const linkedCtx = (overrides: Partial<AccessContext> = {}) =>
  ctx({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }), ...overrides });

describe('resolveDeepLink: identity first', () => {
  it('asks a signed-out user to sign in, keeping a safe return path for a known route', () => {
    const result = resolveDeepLink('/train', ctx({ identity: null }));
    expect(result).toEqual({ kind: 'sign-in', returnTo: '/train' });
  });

  it('tells a signed-out user nothing about a gym id: not the tenant result, not the route', () => {
    const foreign = resolveDeepLink(
      `/gym/${OTHER_GYM}/money`,
      ctx({ identity: null, gyms: loading }),
    );
    expect(foreign.kind).toBe('sign-in');
    const unknown = resolveDeepLink('/no/such/place', ctx({ identity: null }));
    expect(unknown).toEqual({ kind: 'sign-in', returnTo: null });
  });

  it('never stores a return path that is not a known route', () => {
    for (const bad of [
      '/admin',
      '//evil.example/x',
      'javascript:alert(1)',
      '/gym/not-a-uuid/money',
    ]) {
      expect(resolveDeepLink(bad, ctx({ identity: null }))).toEqual({
        kind: 'sign-in',
        returnTo: null,
      });
    }
  });

  it('lets the auth callback through without an identity', () => {
    expect(resolveDeepLink('/auth/callback', ctx({ identity: null })).kind).toBe('allow');
  });

  it('checks identity before looking at gym data that has not loaded', () => {
    const result = resolveDeepLink(`/gym/${GYM}/today`, ctx({ identity: null, gyms: unavailable }));
    expect(result.kind).toBe('sign-in');
  });
});

describe('resolveDeepLink: personal routes need identity only', () => {
  it('opens a personal route offline: no gym, consent or entitlement data is awaited', () => {
    const offline = ctx({ gyms: unavailable, consent: unavailable, entitlements: unavailable });
    for (const path of [
      '/today',
      '/train',
      '/food',
      '/progress',
      '/workout/abc-123',
      '/settings',
    ]) {
      expect(resolveDeepLink(path, offline).kind).toBe('allow');
    }
  });

  it('opens the home route and the tab routes', () => {
    expect(resolveDeepLink('/', ctx()).kind).toBe('allow');
    expect(resolveDeepLink('fitlog://today', ctx()).kind).toBe('allow');
  });

  it('keeps a staff role from changing a personal route: it is the account’s own data', () => {
    expect(resolveDeepLink('/food', staffCtx('owner')).kind).toBe('allow');
  });
});

describe('resolveDeepLink: tenant', () => {
  it('opens a staff route for an owner, manager or front desk authorised for that gym', () => {
    for (const role of ['owner', 'manager', 'front_desk']) {
      const result = resolveDeepLink(`/gym/${GYM}/money`, staffCtx(role));
      expect(result).toMatchObject({ kind: 'allow', workspace: { kind: 'gym', gymId: GYM } });
    }
  });

  it('treats another tenant’s id exactly like a route that does not exist', () => {
    const foreign = resolveDeepLink(`/gym/${OTHER_GYM}/money`, staffCtx('owner'));
    expect(foreign).toMatchObject({ kind: 'fallback', reason: 'unavailable' });
    const missing = resolveDeepLink('/gym/not-a-gym/money', staffCtx('owner'));
    expect(missing).toMatchObject({ kind: 'fallback', reason: 'unavailable' });
    expect(foreign).toEqual({ ...missing });
  });

  it.each(['member', 'trainer', 'coach', '', 'OWNER'])(
    'denies a staff route to the role %p',
    (role) => {
      expect(resolveDeepLink(`/gym/${GYM}/members`, staffCtx(role))).toMatchObject({
        kind: 'fallback',
      });
    },
  );

  it('denies a staff route to a linked member', () => {
    expect(resolveDeepLink(`/gym/${GYM}/money`, linkedCtx())).toMatchObject({ kind: 'fallback' });
  });

  it('opens the gym card for a linked member, and denies it to staff without a link', () => {
    expect(resolveDeepLink(`/gym/${GYM}/card`, linkedCtx()).kind).toBe('allow');
    expect(resolveDeepLink(`/gym/${GYM}/card`, staffCtx('owner')).kind).toBe('fallback');
  });

  it('lets a linked member open only their own member record', () => {
    expect(resolveDeepLink(`/gym/${GYM}/member?memberId=${MEMBER}`, linkedCtx()).kind).toBe(
      'allow',
    );
    expect(
      resolveDeepLink(`/gym/${GYM}/member?memberId=${OTHER_MEMBER}`, linkedCtx()),
    ).toMatchObject({
      kind: 'fallback',
      reason: 'unavailable',
    });
    expect(resolveDeepLink(`/gym/${GYM}/member`, linkedCtx()).kind).toBe('fallback');
    expect(resolveDeepLink(`/gym/${GYM}/receipt?memberId=${OTHER_MEMBER}`, linkedCtx()).kind).toBe(
      'fallback',
    );
  });

  it('lets staff open any member record of their own gym', () => {
    expect(
      resolveDeepLink(`/gym/${GYM}/member?memberId=${OTHER_MEMBER}`, staffCtx('front_desk')).kind,
    ).toBe('allow');
  });

  it('waits while gym memberships load, and fails closed when they cannot be read', () => {
    expect(resolveDeepLink(`/gym/${GYM}/today`, ctx({ gyms: loading }))).toEqual({
      kind: 'pending',
      waitingFor: 'tenant',
    });
    expect(resolveDeepLink(`/gym/${GYM}/today`, ctx({ gyms: unavailable }))).toMatchObject({
      kind: 'fallback',
      reason: 'unavailable',
    });
  });

  it('sends a denial to the current workspace: the personal one, or the gym the member is in', () => {
    const denied = `/gym/${OTHER_GYM}/money`;
    expect(resolveDeepLink(denied, staffCtx('owner'))).toMatchObject({ to: '/today' });
    const inGym: Workspace = { kind: 'gym', gymId: GYM };
    expect(resolveDeepLink(denied, staffCtx('owner', { current: inGym }))).toMatchObject({
      to: { pathname: '/gym/[gymId]/today', params: { gymId: GYM } },
    });
  });

  it('falls back to the personal workspace when the current gym is no longer authorised', () => {
    const revoked: Workspace = { kind: 'gym', gymId: GYM };
    const result = resolveDeepLink('/no/such/route', ctx({ current: revoked }));
    expect(result).toMatchObject({ kind: 'fallback', to: '/today' });
  });

  it.each([
    ['unreadable', unavailable],
    ['still loading', loading],
  ])('never falls back into a gym workspace whose role cannot be confirmed (%s)', (_, gyms) => {
    const inGym: Workspace = { kind: 'gym', gymId: GYM };
    for (const link of [`/gym/${GYM}/today`, '/no/such/route', `/gym/${OTHER_GYM}/money`]) {
      const result = resolveDeepLink(link, ctx({ current: inGym, gyms }));
      if (result.kind === 'fallback') expect(result.to).toBe('/today');
    }
    expect(
      resolveDeepLink(`/gym/${GYM}/today`, ctx({ current: inGym, gyms: unavailable })),
    ).toEqual({ kind: 'fallback', reason: 'unavailable', to: '/today' });
  });

  it('never returns a fallback that the same context would deny', () => {
    const inGym: Workspace = { kind: 'gym', gymId: GYM };
    const contexts = [
      ctx({ current: inGym, gyms: unavailable }),
      ctx({ current: inGym, gyms: loading }),
      ctx({ current: inGym }),
      staffCtx('owner', { current: inGym }),
      linkedCtx({ current: inGym }),
      ctx({ current: personalWs, gyms: unavailable }),
    ];
    const links = [`/gym/${GYM}/today`, `/gym/${OTHER_GYM}/money`, '/no/such/route', '/gym'];
    for (const context of contexts) {
      for (const link of links) {
        const result = resolveDeepLink(link, context);
        if (result.kind !== 'fallback') continue;
        const to = typeof result.to === 'string' ? result.to : result.to.pathname;
        const target = typeof result.to === 'string' ? to : `/gym/${GYM}/today`;
        expect(resolveDeepLink(target, context).kind).not.toBe('fallback');
      }
    }
  });
});

describe('resolveDeepLink: consent and entitlement, after identity and tenant', () => {
  const rules: readonly RouteRule[] = [
    { pattern: '/coach', scope: 'personal', consent: 'ai_processing', entitlement: 'ai' },
    { pattern: '/photos', scope: 'personal', consent: 'photos' },
    { pattern: '/pro-only', scope: 'personal', entitlement: 'ai' },
    { pattern: '/gym/[gymId]/card', scope: 'gym-linked', consent: 'challenges' },
  ];
  const withRules = (c: AccessContext) => (path: string) => resolveDeepLink(path, c, rules);

  it('opens a route when both its consent and its entitlement are held', () => {
    const open = withRules(
      ctx({ consent: ready(new Set(['ai_processing'])), entitlements: ready(new Set(['ai'])) }),
    );
    expect(open('/coach').kind).toBe('allow');
  });

  it('denies on consent before it checks the entitlement', () => {
    const noConsent = withRules(ctx({ entitlements: ready(new Set(['ai'])) }));
    expect(noConsent('/coach')).toMatchObject({ kind: 'fallback', reason: 'consent' });
    const neither = withRules(ctx());
    expect(neither('/coach')).toMatchObject({ kind: 'fallback', reason: 'consent' });
  });

  it('denies on entitlement once consent is held', () => {
    const consented = withRules(ctx({ consent: ready(new Set(['ai_processing'])) }));
    expect(consented('/coach')).toMatchObject({ kind: 'fallback', reason: 'entitlement' });
    expect(consented('/pro-only')).toMatchObject({ kind: 'fallback', reason: 'entitlement' });
  });

  it('checks tenant before consent: a foreign gym with no consent is a tenant denial, not a consent one', () => {
    const c = linkedCtx({ consent: ready(new Set()) });
    const own = withRules(c)(`/gym/${GYM}/card`);
    expect(own).toMatchObject({ kind: 'fallback', reason: 'consent' });
    const foreign = withRules(c)(`/gym/${OTHER_GYM}/card`);
    expect(foreign).toMatchObject({ kind: 'fallback', reason: 'unavailable' });
  });

  it('waits for consent data and for entitlement data only when the route needs them', () => {
    expect(withRules(ctx({ consent: loading }))('/photos')).toEqual({
      kind: 'pending',
      waitingFor: 'consent',
    });
    expect(
      withRules(ctx({ consent: ready(new Set(['ai_processing'])), entitlements: loading }))(
        '/coach',
      ),
    ).toEqual({ kind: 'pending', waitingFor: 'entitlement' });
    expect(resolveDeepLink('/today', ctx({ consent: loading, entitlements: loading })).kind).toBe(
      'allow',
    );
  });

  it('fails closed when consent or entitlement data cannot be read', () => {
    expect(withRules(ctx({ consent: unavailable }))('/photos')).toMatchObject({
      kind: 'fallback',
      reason: 'consent',
    });
    expect(
      withRules(ctx({ consent: ready(new Set(['ai_processing'])), entitlements: unavailable }))(
        '/coach',
      ),
    ).toMatchObject({ kind: 'fallback', reason: 'entitlement' });
  });
});

describe('resolveDeepLink: staff never reach personal health data (PRD 16.1, record 003 section 6)', () => {
  const everything = {
    consent: ready(
      new Set([
        'terms',
        'privacy',
        'ai_processing',
        'marketing',
        'location',
        'photos',
        'challenges',
      ] as const),
    ),
    entitlements: ready(new Set(['ai'] as const)),
  };

  it.each([
    `/gym/${GYM}/sessions`,
    `/gym/${GYM}/body`,
    `/gym/${GYM}/food`,
    `/gym/${GYM}/goals`,
    `/gym/${GYM}/photos`,
    `/gym/${GYM}/member/sessions?memberId=${MEMBER}`,
    `/gym/${GYM}/member/body?memberId=${MEMBER}`,
    `/gym/${GYM}/members/${MEMBER}/progress`,
    `/gym/${GYM}/ai-results`,
  ])('has no route for %s, whatever consent or entitlement is granted', (path) => {
    for (const role of ['owner', 'manager', 'front_desk']) {
      expect(resolveDeepLink(path, staffCtx(role, everything))).toMatchObject({
        kind: 'fallback',
        reason: 'unavailable',
      });
    }
  });

  it('refuses a staff-scope rule that names a consent or an entitlement: consent never unlocks staff', () => {
    const planted: readonly RouteRule[] = [
      { pattern: '/gym/[gymId]/member-health', scope: 'gym-staff', consent: 'photos' },
    ];
    expect(() => validateRoutes(planted)).toThrow(/staff/);
    const result = resolveDeepLink(
      `/gym/${GYM}/member-health`,
      staffCtx('owner', everything),
      planted,
    );
    expect(result).toMatchObject({ kind: 'fallback' });
  });

  it('declares no consent or entitlement on any real staff or either-scope gym route', () => {
    expect(() => validateRoutes(ROUTES)).not.toThrow();
    for (const rule of ROUTES) {
      if (rule.scope === 'gym-staff' || rule.scope === 'gym-either') {
        expect(rule.consent).toBeUndefined();
        expect(rule.entitlement).toBeUndefined();
      }
    }
  });

  it('keeps every personal-data route out of the gym path prefix', () => {
    for (const rule of ROUTES) {
      if (rule.scope === 'personal') expect(rule.pattern.startsWith('/gym/')).toBe(false);
    }
  });
});

describe('resolveDeepLink: parsing', () => {
  it('accepts the app scheme, https links and bare paths for the same route', () => {
    const c = staffCtx('owner');
    for (const link of [
      `/gym/${GYM}/today`,
      `fitlog://gym/${GYM}/today`,
      `/gym/${GYM}/today?x=1#frag`,
      `/gym/${GYM}/today/`,
    ]) {
      expect(resolveDeepLink(link, c)).toMatchObject({
        kind: 'allow',
        workspace: { kind: 'gym', gymId: GYM },
      });
    }
  });

  it.each([
    'javascript:alert(1)',
    'exp://192.168.0.1/--/today',
    `/gym/${GYM}/../${OTHER_GYM}/today`,
    `/gym/${GYM}/%2e%2e/today`,
    `//gym/${GYM}/today`,
    '/today/../settings',
    '/gym/%00/today',
    `/programme/${'a'.repeat(65)}`,
    '/programme/a%2Fb',
    '/programme/a.b',
    '',
    '   ',
  ])('treats %p as not found', (link) => {
    const result = resolveDeepLink(link, staffCtx('owner'));
    expect(result).toMatchObject({ kind: 'fallback', reason: 'unavailable' });
  });

  it('rejects a malformed gym or member id before any lookup', () => {
    expect(resolveDeepLink('/gym/abc/today', staffCtx('owner')).kind).toBe('fallback');
    expect(resolveDeepLink(`/gym/${GYM}/member?memberId=not-a-uuid`, staffCtx('owner')).kind).toBe(
      'fallback',
    );
  });

  it('rejects a link that is not a string route at all', () => {
    expect(resolveDeepLink(undefined as unknown as string, staffCtx('owner')).kind).toBe(
      'fallback',
    );
    expect(resolveDeepLink('/' + 'a'.repeat(5000), staffCtx('owner')).kind).toBe('fallback');
  });

  it('refuses a link over the length limit, and accepts one exactly at it', () => {
    const at = (length: number) => `/today?q=${'a'.repeat(length - '/today?q='.length)}`;
    expect(resolveDeepLink(at(2048), ctx()).kind).toBe('allow');
    expect(resolveDeepLink(at(2049), ctx()).kind).toBe('fallback');
  });
});

describe('resolveDeepLink: hardening found in review', () => {
  it.each(['trainer', 'member', '', 'coach'])(
    'denies a gym-either route to the role %p, even for another member’s record',
    (role) => {
      for (const route of ['member', 'receipt', 'membership', 'freezes']) {
        const link = `/gym/${GYM}/${route}?memberId=${OTHER_MEMBER}`;
        expect(resolveDeepLink(link, staffCtx(role))).toMatchObject({ kind: 'fallback' });
      }
    },
  );

  it('matches an upper-case gym id and member id against lower-case keys, and carries the lower-case id', () => {
    // Ids with hex letters, so that upper and lower case really differ.
    const upper = HEX_GYM.toUpperCase();
    const staff = ctx({ gyms: ready({ roles: new Map([[HEX_GYM, 'owner']]), linked: new Map() }) });
    expect(resolveDeepLink(`/gym/${upper}/today`, staff)).toMatchObject({
      kind: 'allow',
      workspace: { kind: 'gym', gymId: HEX_GYM },
    });
    const linked = ctx({
      gyms: ready({ roles: new Map(), linked: new Map([[HEX_GYM, HEX_MEMBER]]) }),
    });
    const own = `/gym/${upper}/member?memberId=${HEX_MEMBER.toUpperCase()}`;
    expect(resolveDeepLink(own, linked).kind).toBe('allow');
    const other = `/gym/${upper}/member?memberId=${OTHER_HEX_MEMBER.toUpperCase()}`;
    expect(resolveDeepLink(other, linked).kind).toBe('fallback');
  });

  it('refuses a repeated memberId, so the gate and a screen cannot read different ids', () => {
    const repeated = `/gym/${GYM}/member?memberId=${MEMBER}&memberId=${OTHER_MEMBER}`;
    expect(resolveDeepLink(repeated, linkedCtx())).toMatchObject({ kind: 'fallback' });
    expect(resolveDeepLink(repeated, staffCtx('owner'))).toMatchObject({ kind: 'fallback' });
  });

  it('does not read a memberId that sits after a fragment', () => {
    const link = `/gym/${GYM}/member#x?memberId=${MEMBER}`;
    expect(resolveDeepLink(link, linkedCtx())).toMatchObject({ kind: 'fallback' });
    expect(resolveDeepLink(`/gym/${GYM}/today#?memberId=bad`, staffCtx('owner')).kind).toBe(
      'allow',
    );
  });

  it('opens the add-member screen with memberId=new for staff only, and no other route', () => {
    const create = `/gym/${GYM}/member-edit?memberId=new`;
    for (const role of ['owner', 'manager', 'front_desk']) {
      expect(resolveDeepLink(create, staffCtx(role)).kind).toBe('allow');
    }
    expect(resolveDeepLink(create, linkedCtx()).kind).toBe('fallback');
    expect(resolveDeepLink(`/gym/${GYM}/member?memberId=new`, staffCtx('owner')).kind).toBe(
      'fallback',
    );
    expect(resolveDeepLink(`/gym/${GYM}/receipt?memberId=new`, linkedCtx()).kind).toBe('fallback');
    expect(resolveDeepLink(`/gym/${GYM}/member-edit?memberId=NEW`, staffCtx('owner')).kind).toBe(
      'fallback',
    );
  });

  it('accepts a staff-only allowsNew rule and rejects one on another scope', () => {
    expect(() =>
      validateRoutes([{ pattern: '/a/[gymId]/x', scope: 'gym-staff', allowsNew: true }]),
    ).not.toThrow();
    expect(() => validateRoutes([{ pattern: '/a', scope: 'personal', allowsNew: true }])).toThrow(
      /new record/,
    );
  });

  it('hides the gym tab route itself until the pilot is enabled', () => {
    expect(resolveDeepLink('/gym', ctx({ gymPilotEnabled: true })).kind).toBe('allow');
    expect(resolveDeepLink('/gym', ctx({ gymPilotEnabled: false }))).toMatchObject({
      kind: 'fallback',
      reason: 'unavailable',
    });
    // The pilot flag opens and closes only the tab route, not a gym the account already holds.
    expect(
      resolveDeepLink(`/gym/${GYM}/today`, staffCtx('owner', { gymPilotEnabled: false })).kind,
    ).toBe('allow');
  });

  it('refuses web links: a host alone is never trusted', () => {
    for (const link of [
      `https://fitlog.example/gym/${GYM}/today`,
      'http://evil.example/today',
      'https://evil.example/today',
      // The host reads as a route name if the scheme is ignored.
      'https://today',
      `http://gym/${GYM}/today`,
    ]) {
      expect(resolveDeepLink(link, staffCtx('owner'))).toMatchObject({ kind: 'fallback' });
    }
  });

  it('keeps a valid memberId in the signed-out return path and drops an invalid or new one', () => {
    const signedOut = ctx({ identity: null });
    expect(
      resolveDeepLink(`/gym/${GYM}/member?memberId=${HEX_MEMBER.toUpperCase()}`, signedOut),
    ).toEqual({
      kind: 'sign-in',
      returnTo: `/gym/${GYM}/member?memberId=${HEX_MEMBER}`,
    });
    expect(resolveDeepLink(`/gym/${GYM}/member?memberId=bad`, signedOut)).toMatchObject({
      kind: 'sign-in',
    });
    expect(resolveDeepLink(`/gym/${GYM}/member-edit?memberId=new`, signedOut)).toEqual({
      kind: 'sign-in',
      returnTo: `/gym/${GYM}/member-edit`,
    });
  });
});

describe('route table', () => {
  it('has one rule per pattern', () => {
    const patterns = ROUTES.map((rule) => rule.pattern);
    expect(new Set(patterns).size).toBe(patterns.length);
  });

  it('covers every route file the app has', () => {
    // A screen without a rule is unreachable by link and in the app, so a new route file must add one.
    const known = ROUTES.map((rule) => rule.pattern);
    const files = appRoutePatterns();
    expect(files.length).toBeGreaterThan(30);
    for (const pattern of files) expect(known).toContain(pattern);
    for (const pattern of known) expect(files).toContain(pattern);
  });

  it('rejects a duplicate pattern and an unknown scope', () => {
    expect(() =>
      validateRoutes([
        { pattern: '/a', scope: 'personal' },
        { pattern: '/a', scope: 'personal' },
      ]),
    ).toThrow(/duplicate/);
    expect(() => validateRoutes([{ pattern: '/a', scope: 'nope' as RouteRule['scope'] }])).toThrow(
      /scope/,
    );
  });
});

// G19.app: the links kept on the phone open a linked member's own routes while the live answer is not there, and nothing else.
describe('links kept on this phone (offline cold start)', () => {
  const kept = new Map([[GYM, MEMBER]]);
  const without = (status: 'loading' | 'unavailable') => ctx({ gyms: { status }, cachedLinked: kept });

  it.each(['card', 'checkin', 'permissions'])(
    'opens /gym/x/%s while the access is loading or unreadable',
    (screen) => {
      for (const status of ['loading', 'unavailable'] as const) {
        expect(resolveDeepLink(`/gym/${GYM}/${screen}`, without(status)).kind).toBe('allow');
      }
    },
  );

  it.each(ROUTES.filter((r) => r.scope === 'gym-staff' || r.scope === 'gym-either').map((r) => r.pattern))(
    '%s stays closed on the kept links alone',
    (pattern) => {
      const link = `${pattern.replace('[gymId]', GYM)}?memberId=${MEMBER}`;
      expect(resolveDeepLink(link, without('unavailable')).kind).toBe('fallback');
      expect(resolveDeepLink(link, without('loading')).kind).toBe('pending');
    },
  );

  it('another gym is not opened', () => {
    const other = '99999999-9999-4999-8999-999999999999';
    expect(resolveDeepLink(`/gym/${other}/card`, without('unavailable')).kind).toBe('fallback');
  });

  it('a live answer wins: without the link the route is denied whatever was kept', () => {
    expect(resolveDeepLink(`/gym/${GYM}/card`, ctx({ cachedLinked: kept })).kind).toBe('fallback');
  });

  it('the pilot flag still applies', () => {
    const off = { ...without('unavailable'), gymPilotEnabled: false };
    expect(resolveDeepLink('/gym', off).kind).toBe('fallback');
  });
});
