// The one place an Edge Function writes a log line (PL-9; PRD 22.1, 23.2; 003 3.11). A line is JSON built from the named
// fields below and nothing else: there is no message, no error text, no body and no header, so a phone number, a member's
// meal text or a token has no way in. IDs are kept only when they are UUIDs, codes only when they are constants of ours.
// Every line carries the request ID; a caller's `x-request-id` is used when it is a UUID, and the response names it.
// scripts/backend/function-logs.test.mjs refuses any other `console` call under supabase/functions.

export interface LogFields {
  readonly event: 'request' | 'ai.job';
  readonly requestId?: string | undefined;
  readonly operationId?: string | undefined;
  readonly jobId?: string | undefined;
  readonly status?: number | undefined;
  readonly outcome?: string | undefined;
  readonly code?: string | undefined;
  readonly durationMs?: number | undefined;
}
export type Log = (fields: LogFields) => void;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
const EVENTS = new Set(['request', 'ai.job']);
const OUTCOMES = new Set(['ready', 'failed', 'retry', 'cancelled', 'stale', 'duplicate']);

const id = (value: unknown) => (typeof value === 'string' && UUID.test(value) ? value : undefined);
const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;

export interface LoggerOptions {
  readonly write?: (line: string) => void;
  readonly now?: () => number;
}

export function createLogger(
  fn: string,
  { write = (line) => console.log(line), now = Date.now }: LoggerOptions = {},
): Log {
  return (fields) => {
    const { code, outcome } = fields;
    write(
      JSON.stringify({
        time: new Date(now()).toISOString(),
        fn,
        event: EVENTS.has(fields.event) ? fields.event : 'unknown',
        requestId: id(fields.requestId),
        operationId: id(fields.operationId),
        jobId: id(fields.jobId),
        status: count(fields.status),
        outcome: outcome && OUTCOMES.has(outcome) ? outcome : undefined,
        code: typeof code === 'string' && CODE.test(code) ? code : undefined,
        durationMs: count(fields.durationMs),
      }),
    );
  };
}

export interface RequestLogOptions extends LoggerOptions {
  /** Told about a failure the handler did not catch (the error monitor, which scrubs what it sends). */
  readonly report?: (error: unknown) => Promise<unknown>;
}

/** The `code` of a refusal's JSON body; the logger keeps it only if it is shaped like one of our constants. */
async function refusalCode(response: Response): Promise<string | undefined> {
  if (response.status < 400) return undefined;
  try {
    const body: unknown = await response.clone().json();
    const code = (body as { code?: unknown } | null)?.code;
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

/** Serves `handle`, logging one line per request. `handle` gets a logger already bound to this request's ID. */
export function withRequestLog(
  fn: string,
  handle: (request: Request, log: Log) => Promise<Response>,
  { report, ...options }: RequestLogOptions = {},
): (request: Request) => Promise<Response> {
  const write = createLogger(fn, options);
  const now = options.now ?? Date.now;
  return async (request) => {
    const started = now();
    const requestId = id(request.headers.get('x-request-id')) ?? crypto.randomUUID();
    const operationId = id(request.headers.get('x-operation-id'));
    const log: Log = (fields) => write({ ...fields, requestId });
    let response: Response;
    let code: string | undefined;
    try {
      response = await handle(request, log);
      code = await refusalCode(response);
    } catch (error) {
      code = 'UNHANDLED';
      await report?.(error);
      response = new Response(
        JSON.stringify({ code: 'INTERNAL', message: 'Something went wrong; try again' }),
        { status: 500, headers: { 'content-type': 'application/json' } },
      );
    }
    response.headers.set('x-request-id', requestId);
    log({
      event: 'request',
      operationId,
      status: response.status,
      code,
      durationMs: now() - started,
    });
    return response;
  };
}
