// Error monitoring for the Edge Functions (PL-2, PRD 21.1). A function reports an unexpected failure with `report(error)`; the
// SDK loads only when SENTRY_DSN_SERVER is set, so a project without the secret sends nothing. An event never carries the
// request, its headers, the member, extras or the server name, and long messages are cut: a function handles a member's private
// image keys and health data, and none of it may reach a monitoring service. Errors in monitoring itself never reach the caller.

export interface ServerSdk {
  init(options: Record<string, unknown>): unknown;
  captureException(error: unknown): string | undefined;
  captureMessage(message: string, level?: string): string | undefined;
  flush(timeoutMs: number): Promise<boolean>;
}

const MAX_TEXT = 200;
const FLUSH_MS = 2000;
const SENTRY_DSN = /^https:\/\/[A-Za-z0-9]+@[A-Za-z0-9.-]+\.sentry\.io\/\d+$/;
type Loose = Record<string, unknown>;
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
const cut = (text: unknown) =>
  typeof text === 'string'
    ? REDACTIONS.reduce((out, [pattern, label]) => out.replace(pattern, label), text).slice(
        0,
        MAX_TEXT,
      )
    : text;

/** The event as sent: the error and where it happened, never the request or the member. */
export function scrubServerEvent<T extends Loose>(event: T): T {
  const out: Loose = { ...event };
  for (const key of ['request', 'user', 'extra', 'server_name']) delete out[key];
  if (typeof out.message === 'string') out.message = cut(out.message);
  const exception = out.exception as { values?: Loose[] } | undefined;
  if (exception?.values) {
    out.exception = {
      ...exception,
      values: exception.values.map((value) => ({ ...value, value: cut(value.value) })),
    };
  }
  if (Array.isArray(out.breadcrumbs)) {
    out.breadcrumbs = (out.breadcrumbs as Loose[])
      .filter((crumb) => !['xhr', 'fetch', 'console'].includes(String(crumb.category)))
      .map(({ category, timestamp }) => ({ category, timestamp }));
  }
  return out as T;
}

export interface ServerMonitoringOptions {
  dsn: string | undefined;
  environment: string;
  load: () => Promise<ServerSdk>;
}

export function createServerMonitoring({ dsn, environment, load }: ServerMonitoringOptions) {
  let sdk: Promise<ServerSdk | undefined> | undefined;
  const ready = () =>
    (sdk ??= (async () => {
      if (!dsn || !SENTRY_DSN.test(dsn)) return undefined;
      try {
        const loaded = await load();
        loaded.init({
          dsn,
          environment,
          sendDefaultPii: false,
          tracesSampleRate: 0,
          beforeSend: scrubServerEvent,
        });
        return loaded;
      } catch {
        return undefined;
      }
    })());
  const send = async (use: (loaded: ServerSdk) => string | undefined) => {
    try {
      const loaded = await ready();
      if (!loaded) return undefined;
      const eventId = use(loaded);
      // True when the SDK's queue emptied inside the wait, which is when the monitor has taken the event.
      const delivered = await loaded.flush(FLUSH_MS);
      return eventId ? { eventId, delivered } : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    /** Reports an unexpected error and waits for it to leave. Returns the event id and whether it was delivered, or undefined when monitoring is off or failed. */
    report: (error: unknown) => send((loaded) => loaded.captureException(error)),
    /** Sends one test message (the monitoring check). */
    check: () =>
      send((loaded) => loaded.captureMessage('FitLog staging monitoring check (server)', 'info')),
  };
}

/** The monitoring of this function, from its secrets. */
export function serverMonitoring() {
  return createServerMonitoring({
    dsn: Deno.env.get('SENTRY_DSN_SERVER'),
    environment: Deno.env.get('SENTRY_ENVIRONMENT') ?? 'unknown',
    load: async () => (await import('npm:@sentry/deno@8.55.2')) as unknown as ServerSdk,
  });
}

/** Whether an Authorization header carries a token whose payload names the service role. The gateway has verified its signature. */
export function isServiceRoleBearer(header: string | null | undefined): boolean {
  const token = /^Bearer (\S+)$/.exec(header ?? '')?.[1];
  const payload = token?.split('.')[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return claims?.role === 'service_role';
  } catch {
    return false;
  }
}
