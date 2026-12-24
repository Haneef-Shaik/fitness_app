/**
 * Error monitoring (PL-2, PRD 21.1). The Sentry SDK starts only in a build that carries EXPO_PUBLIC_SENTRY_DSN (staging and
 * production builds; the DSN is public by design). A build without one loads nothing. Nothing a member logged may leave the
 * phone in an event: no default PII, no request or breadcrumb data, no extras, no user, no device name, no tracing, and long
 * messages are cut (`scrubEvent`). A build made with EXPO_PUBLIC_SENTRY_TEST_EVENT=1 sends one test event at start-up, to prove
 * the path end to end; no other build does.
 */
export interface MonitoringSdk {
  init(options: Record<string, unknown>): unknown;
  captureMessage(message: string, level?: string): string | undefined;
  captureException(error: unknown): string | undefined;
}

const MAX_TEXT = 200;
/** Breadcrumb kinds whose text or data carry addresses or what the member typed. */
const DROPPED_CRUMBS = new Set(['xhr', 'fetch', 'console']);
const SENTRY_DSN = /^https:\/\/[A-Za-z0-9]+@[A-Za-z0-9.-]+\.sentry\.io\/\d+$/;

/** Addresses, emails, ids, tokens and phone numbers inside an error text: a failed request names the private image it asked for. */
const REDACTIONS: [RegExp, string][] = [
  [/https?:\/\/[^\s)'"]+/g, '[url]'],
  [/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[token]'],
  [/Expo(?:nent)?PushToken\[[^\]]*\]/g, '[token]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]'],
  // An international number, or an Indian mobile as people write it: with 91 or 0 in front, or split five and five.
  [/\+\d[\d ()-]{6,17}\d|(?<!\d)(?:(?:91|0)[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/g, '[phone]'],
];
/** `text` without addresses, emails, ids, tokens or phone numbers, cut to `max` characters. */
export const redact = (text: string, max: number) =>
  REDACTIONS.reduce((out, [pattern, label]) => out.replace(pattern, label), text).slice(0, max);
const cut = (text: unknown) => (typeof text === 'string' ? redact(text, MAX_TEXT) : text);

type Loose = Record<string, unknown>;

/** The event as sent: the error and where it happened, never who or what the member logged. */
export function scrubEvent<T extends Loose>(event: T): T {
  const out: Loose = { ...event };
  for (const key of ['user', 'request', 'extra', 'server_name']) delete out[key];
  if (typeof out.message === 'string') out.message = cut(out.message);
  const exception = out.exception as { values?: Loose[] } | undefined;
  if (exception?.values) {
    out.exception = {
      ...exception,
      values: exception.values.map((value) => ({ ...value, value: cut(value.value) })),
    };
  }
  const contexts = out.contexts as Record<string, Loose> | undefined;
  if (contexts?.device) {
    const { name: _name, ...device } = contexts.device;
    out.contexts = { ...contexts, device };
  }
  if (Array.isArray(out.breadcrumbs)) {
    out.breadcrumbs = (out.breadcrumbs as Loose[])
      .filter((crumb) => !DROPPED_CRUMBS.has(String(crumb.category)))
      .map(({ category, timestamp }) => ({ category, timestamp }));
  }
  return out as T;
}

/**
 * A breadcrumb as the SDK records it, before it is copied to the native layer (which is what a native crash report carries):
 * request and console crumbs go, the others keep only their kind and time.
 */
export function scrubBreadcrumb<T extends Loose>(crumb: T): Loose | null {
  if (DROPPED_CRUMBS.has(String(crumb.category))) return null;
  return { category: crumb.category, timestamp: crumb.timestamp };
}

export interface MonitoringOptions {
  dsn: string;
  environment: string;
  testEvent: boolean;
  /** Loads the SDK; called only when the DSN is valid. */
  load: () => MonitoringSdk;
}

export function createMonitoring({ dsn, environment, testEvent, load }: MonitoringOptions) {
  let sdk: MonitoringSdk | null = null;
  return {
    /** Starts the SDK once. Returns whether monitoring is on; a failure to start never reaches the app. */
    start(): boolean {
      if (sdk) return true;
      if (!SENTRY_DSN.test(dsn)) return false;
      try {
        const loaded = load();
        // The SDK logs whether the monitor accepted an event (read from logcat) only in the one build that asks for the test event.
        loaded.init({
          dsn,
          environment,
          sendDefaultPii: false,
          tracesSampleRate: 0,
          beforeSend: scrubEvent,
          beforeBreadcrumb: scrubBreadcrumb,
          debug: testEvent,
        });
        sdk = loaded;
        if (testEvent) loaded.captureMessage('FitLog staging monitoring check (app)', 'info');
        return true;
      } catch {
        return false;
      }
    },
    /** Reports a failure the app caught and recovered from; does nothing while monitoring is off. */
    captureError(error: unknown): void {
      try {
        sdk?.captureException(error);
      } catch {
        // The monitor's own failure never reaches the app.
      }
    },
  };
}

let monitoring: ReturnType<typeof createMonitoring> | null = null;

/** Starts monitoring from the build's public values. The names are read in full so the bundler inlines them. */
export function initMonitoring(): boolean {
  monitoring = createMonitoring({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? '',
    environment: process.env.EXPO_PUBLIC_APP_ENV || 'development',
    testEvent: process.env.EXPO_PUBLIC_SENTRY_TEST_EVENT === '1',
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the build has a DSN, so a plain build never starts the SDK
    load: () => require('@sentry/react-native') as MonitoringSdk,
  });
  return monitoring.start();
}

export const captureError = (error: unknown): void => monitoring?.captureError(error);
