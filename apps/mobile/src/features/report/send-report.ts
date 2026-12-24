import type { ReportPayload } from './report-payload';

const TIMEOUT_MS = 45_000;

/**
 * Sends one report and resolves only when the receiver says it is stored. The receiver is a Google Apps Script web
 * app: it answers 200 even when it refuses, so the body decides, and it answers through a redirect that `fetch`
 * follows. The body goes as plain text, which a browser sends without a preflight the script could not answer.
 */
export async function sendReport(
  url: string,
  payload: ReportPayload,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const answer = (await response.json()) as { ok?: unknown } | null;
    if (!response.ok || answer?.ok !== true) throw new Error('The report was not stored');
  } finally {
    clearTimeout(timer);
  }
}
