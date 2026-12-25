import { sendReport } from '../send-report';
import type { ReportPayload } from '../report-payload';

const payload = { v: 1, id: 'r-1', comment: 'It froze' } as unknown as ReportPayload;
const answer = (body: unknown, ok = true) =>
  jest.fn(async () => ({ ok, json: async () => body }) as Response);

describe('sendReport', () => {
  it('posts the report as plain text and resolves once it is stored', async () => {
    const fetcher = answer({ ok: true });
    await sendReport('https://example.test/exec', payload, fetcher);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.test/exec');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'text/plain;charset=utf-8' });
    expect(JSON.parse(String(init.body))).toEqual(payload);
  });

  it.each([
    ['a refusal, which the script answers with 200', answer({ ok: false, error: 'BUSY' })],
    ['an empty answer', answer(null)],
    ['a failing status', answer({ ok: true }, false)],
  ])('fails on %s', async (_name, fetcher) => {
    await expect(sendReport('https://example.test/exec', payload, fetcher)).rejects.toThrow(
      'not stored',
    );
  });

  it('gives up when the receiver never answers', async () => {
    jest.useFakeTimers();
    try {
      const never = jest.fn(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_done, fail) => {
            init?.signal?.addEventListener('abort', () => fail(new Error('aborted')));
          }),
      );
      const sent = sendReport('https://example.test/exec', payload, never as typeof fetch);
      const failed = expect(sent).rejects.toThrow('aborted');
      jest.advanceTimersByTime(45_000);
      await failed;
    } finally {
      jest.useRealTimers();
    }
  });
});
