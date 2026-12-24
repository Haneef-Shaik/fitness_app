import {
  captureError,
  createMonitoring,
  initMonitoring,
  scrubBreadcrumb,
  scrubEvent,
  type MonitoringSdk,
} from '../monitoring';

// PL-2: error monitoring in the app. The SDK is a fake here; what the tests hold is what the app sends and does not send. A
// FitLog event never carries who the member is, what they logged (request bodies, breadcrumb data, extras) or the device's name,
// and a build without a DSN loads nothing.
const DSN = 'https://publickey@o123.ingest.us.sentry.io/456';

function fakeSdk() {
  const calls: { init: Record<string, unknown>[]; messages: unknown[][]; errors: unknown[] } = {
    init: [],
    messages: [],
    errors: [],
  };
  const sdk: MonitoringSdk = {
    init: (options) => calls.init.push(options as Record<string, unknown>),
    captureMessage: (...args) => {
      calls.messages.push(args);
      return 'event-id-1';
    },
    captureException: (error) => {
      calls.errors.push(error);
      return 'event-id-2';
    },
  };
  return { sdk, calls };
}

describe('scrubEvent', () => {
  it('rewrites a phone number and a push token inside an error text (PL-9)', () => {
    const push = 'ExponentPushToken[abcdefghijklmnop]';
    const out = scrubEvent({
      message: `send to +919876543210 or 9876543210 by ${push}`,
      exception: { values: [{ value: `no route to +91 98765 43210 for ${push}` }] },
    });
    expect(out.message).toBe('send to [phone] or [phone] by [token]');
    expect(out.exception.values[0]?.value).toBe('no route to [phone] for [token]');
  });

  it('removes a mobile number written with 91 or 0 or in two halves, and leaves a timestamp', () => {
    for (const phone of ['919876543210', '09876543210', '98765 43210', '98765-43210'])
      expect(scrubEvent({ message: `call ${phone} now` }).message).toBe('call [phone] now');
    expect(scrubEvent({ message: 'at 1798050169000' }).message).toBe('at 1798050169000');
  });

  it('drops the member, the request, extras and the device name, and keeps the error', () => {
    const event = {
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'x is undefined',
            stacktrace: { frames: [{ filename: 'a.js' }] },
          },
        ],
      },
      user: { id: 'u1', email: 'a@b.c', ip_address: '1.2.3.4' },
      request: { url: 'https://x/rest/v1/body_entries?weight=81', data: { weight: 81 } },
      extra: { meal: 'dal' },
      server_name: 'phone-of-someone',
      contexts: { device: { name: 'Adya phone', model: 'Pixel 8' }, os: { name: 'Android' } },
    };
    const out = scrubEvent(event as never) as Record<string, unknown>;
    expect(out).not.toHaveProperty('user');
    expect(out).not.toHaveProperty('request');
    expect(out).not.toHaveProperty('extra');
    expect(out).not.toHaveProperty('server_name');
    expect((out.contexts as Record<string, Record<string, unknown>>).device).toEqual({
      model: 'Pixel 8',
    });
    expect((out.contexts as Record<string, unknown>).os).toEqual({ name: 'Android' });
    expect((out.exception as { values: { type: string }[] }).values[0]?.type).toBe('TypeError');
  });

  it('keeps only the kind and the time of breadcrumbs, drops network and console ones, and strips their data', () => {
    const out = scrubEvent({
      breadcrumbs: [
        {
          category: 'navigation',
          timestamp: 1,
          message: '/body',
          data: { from: '/today', to: '/body' },
        },
        { category: 'xhr', timestamp: 2, data: { url: 'https://x/rest/v1/meals?user=1' } },
        { category: 'fetch', timestamp: 3, data: { url: 'https://x' } },
        { category: 'console', timestamp: 4, message: 'weight 81' },
        { category: 'ui.click', timestamp: 5, message: 'Save', data: { target: 'x' } },
      ],
    } as never) as { breadcrumbs: Record<string, unknown>[] };
    expect(out.breadcrumbs).toEqual([
      { category: 'navigation', timestamp: 1 },
      { category: 'ui.click', timestamp: 5 },
    ]);
  });

  it('truncates a long message so a server error cannot carry rows of data', () => {
    const long = `insert into meal_items ${'x'.repeat(500)}`;
    const out = scrubEvent({
      message: long,
      exception: { values: [{ type: 'Error', value: long }] },
    } as never) as {
      message: string;
      exception: { values: { value: string }[] };
    };
    expect(out.message.length).toBeLessThanOrEqual(200);
    expect(out.exception.values[0]?.value.length).toBeLessThanOrEqual(200);
    expect(out.exception.values[0]?.value.startsWith('insert into meal_items')).toBe(true);
  });

  it('leaves an event with nothing to scrub as it is', () => {
    expect(scrubEvent({ level: 'info' } as never)).toEqual({ level: 'info' });
  });
});

describe('createMonitoring', () => {
  it('does nothing and loads no SDK without a DSN', () => {
    const load = jest.fn();
    expect(
      createMonitoring({ dsn: '', environment: 'staging', testEvent: false, load }).start(),
    ).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('refuses a DSN that is not an https Sentry address, so a typo cannot send events elsewhere', () => {
    for (const dsn of ['http://k@o1.ingest.sentry.io/1', 'https://k@example.com/1', 'not a url']) {
      const load = jest.fn();
      expect(
        createMonitoring({ dsn, environment: 'staging', testEvent: false, load }).start(),
      ).toBe(false);
      expect(load).not.toHaveBeenCalled();
    }
  });

  it('starts the SDK with no default PII, no tracing, the scrubber and the environment', () => {
    const { sdk, calls } = fakeSdk();
    expect(
      createMonitoring({
        dsn: DSN,
        environment: 'staging',
        testEvent: false,
        load: () => sdk,
      }).start(),
    ).toBe(true);
    expect(calls.init).toHaveLength(1);
    expect(calls.init[0]).toMatchObject({
      dsn: DSN,
      environment: 'staging',
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeSend: scrubEvent,
      debug: false,
    });
    expect(calls.messages).toEqual([]);
  });

  it('sends one test event only when the build asks for it, and only once', () => {
    const { sdk, calls } = fakeSdk();
    const monitoring = createMonitoring({
      dsn: DSN,
      environment: 'staging',
      testEvent: true,
      load: () => sdk,
    });
    monitoring.start();
    monitoring.start();
    expect(calls.init).toHaveLength(1);
    expect(calls.init[0]).toMatchObject({ debug: true });
    expect(calls.messages).toEqual([['FitLog staging monitoring check (app)', 'info']]);
  });

  it('reports a failing SDK start as not started, never as a crash of the app', () => {
    const monitoring = createMonitoring({
      dsn: DSN,
      environment: 'staging',
      testEvent: false,
      load: () => {
        throw new Error('native module missing');
      },
    });
    expect(monitoring.start()).toBe(false);
  });
});

describe('initMonitoring', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('does nothing in a build without EXPO_PUBLIC_SENTRY_DSN', () => {
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    expect(initMonitoring()).toBe(false);
  });

  it('starts the real SDK module when the build has a DSN, with the environment and test flag from the build', () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = DSN;
    process.env.EXPO_PUBLIC_APP_ENV = 'staging';
    process.env.EXPO_PUBLIC_SENTRY_TEST_EVENT = '1';
    const init = jest.fn();
    const captureMessage = jest.fn();
    jest.doMock('@sentry/react-native', () => ({ init, captureMessage }), { virtual: false });
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the build values are read when initMonitoring runs, and the SDK mock must be in place before it loads
      const fresh = require('../monitoring') as typeof import('../monitoring');
      expect(fresh.initMonitoring()).toBe(true);
    });
    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({ dsn: DSN, environment: 'staging' }),
    );
    expect(captureMessage).toHaveBeenCalledTimes(1);
    jest.dontMock('@sentry/react-native');
  });
});

describe('what a message may carry (PL-2 review)', () => {
  const SECRETS = [
    'https://abc.supabase.co/storage/v1/object/sign/personal-images/0b3b5c1e-6a4d-4b53-9d4f-2f5a3c9e7a10/photo.jpg?token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig',
    'member@example.com',
    '0b3b5c1e-6a4d-4b53-9d4f-2f5a3c9e7a10',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJlLXNpZ25hdHVyZQ',
  ];

  it('replaces addresses, emails, ids and tokens in the message and in the exception text', () => {
    const text = `failed for ${SECRETS.join(' and ')} twice`;
    const out = scrubEvent({
      message: text,
      exception: { values: [{ type: 'Error', value: text }] },
    });
    for (const secret of SECRETS) {
      expect(JSON.stringify(out)).not.toContain(secret);
    }
    expect(out.message).toContain('failed for');
    expect(out.exception.values?.[0]?.type).toBe('Error');
  });

  it('cuts a long message at exactly 200 characters', () => {
    expect(scrubEvent({ message: 'm'.repeat(500) }).message).toHaveLength(200);
  });

  it('drops request-like breadcrumbs and keeps only the kind and time of the others, before the native sync', () => {
    for (const category of ['xhr', 'fetch', 'console']) {
      expect(scrubBreadcrumb({ category, message: 'x', data: { url: 'https://x' } })).toBeNull();
    }
    expect(
      scrubBreadcrumb({
        category: 'navigation',
        timestamp: 1,
        message: '/body',
        data: { to: '/body' },
      }),
    ).toEqual({ category: 'navigation', timestamp: 1 });
    expect(
      scrubBreadcrumb({ category: 'ui.click', timestamp: 7, message: 'Save', data: { a: 1 } }),
    ).toEqual({ category: 'ui.click', timestamp: 7 });
  });

  it('hands the SDK the breadcrumb scrubber, so a native crash report is covered too', () => {
    const { sdk, calls } = fakeSdk();
    createMonitoring({
      dsn: DSN,
      environment: 'staging',
      testEvent: false,
      load: () => sdk,
    }).start();
    expect(calls.init[0]?.beforeBreadcrumb).toBe(scrubBreadcrumb);
  });

  it('replaces an address that holds no id and no token, in the message and in the exception text', () => {
    const text =
      'GET https://abc.supabase.co/rest/v1/body_entries?weight=81 and http://10.0.0.5:54321/rest/v1/meals?kcal=400 failed';
    const out = scrubEvent({
      message: text,
      exception: { values: [{ type: 'Error', value: text }] },
    });
    const sent = JSON.stringify(out);
    expect(out.message).toBe('GET [url] and [url] failed');
    expect(out.exception.values?.[0]?.value).toBe('GET [url] and [url] failed');
    for (const leak of ['abc.supabase.co', 'weight=81', '10.0.0.5', 'kcal=400']) {
      expect(sent).not.toContain(leak);
    }
  });
});

describe('captureError', () => {
  const failure = new Error('a screen failed');
  const options = { environment: 'staging', testEvent: false };

  it('passes a recovered failure on once monitoring is running, and nothing before', () => {
    const { sdk, calls } = fakeSdk();
    const monitoring = createMonitoring({ ...options, dsn: DSN, load: () => sdk });
    monitoring.captureError(failure);
    expect(calls.errors).toEqual([]);
    monitoring.start();
    monitoring.captureError(failure);
    expect(calls.errors).toEqual([failure]);
  });

  it('never throws, even when the monitor does', () => {
    const { sdk } = fakeSdk();
    const broken: MonitoringSdk = {
      ...sdk,
      captureException: () => {
        throw new Error('monitor down');
      },
    };
    const monitoring = createMonitoring({ ...options, dsn: DSN, load: () => broken });
    monitoring.start();
    expect(() => monitoring.captureError(failure)).not.toThrow();
    expect(() => captureError(failure)).not.toThrow();
  });
});
