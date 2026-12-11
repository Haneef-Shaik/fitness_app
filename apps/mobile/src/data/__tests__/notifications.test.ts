/** B-04's inbox client on MB-7 (notifications_v1, notification_mark_v1, notifications_mark_all_read_v1). */
import { INBOX_PAGE, InboxError, inboxClient, type InboxPort } from '../notifications';

const row = (over: Record<string, unknown> = {}) => ({
  id: '80000000-0000-4000-8000-000000000001',
  kind: 'export_ready',
  destination: 'account/export/70000000-0000-4000-8000-000000000001',
  params: {},
  createdAt: '2026-12-05T05:00:00.000Z',
  read: false,
  readAt: null,
  revision: 1,
  ...over,
});
const port = (over: Partial<InboxPort> = {}): InboxPort => ({
  list: jest.fn(async () => ({ unread: 1, items: [row()] })),
  mark: jest.fn(async () => row({ read: true, readAt: '2026-12-05T06:00:00.000Z', revision: 2 })),
  markAll: jest.fn(async () => 1),
  ...over,
});

describe('inboxClient', () => {
  it('asks for one page of 50 and returns it parsed', async () => {
    const p = port();
    const inbox = await inboxClient(p).load();
    expect(p.list).toHaveBeenCalledWith(INBOX_PAGE);
    expect(INBOX_PAGE).toBe(50);
    expect(inbox).toMatchObject({ unread: 1, items: [{ kind: 'export_ready', read: false }] });
  });

  it('skips a notice of a kind this app does not know, keeping the rest', async () => {
    const p = port({
      list: jest.fn(async () => ({
        unread: 2,
        items: [row({ id: '80000000-0000-4000-8000-000000000009', kind: 'promo' }), row()],
      })),
    });
    const inbox = await inboxClient(p).load();
    expect(inbox.items.map((i) => i.id)).toEqual(['80000000-0000-4000-8000-000000000001']);
    expect(inbox.unread).toBe(2);
  });

  it('refuses an answer that is not an inbox', async () => {
    const p = port({ list: jest.fn(async () => ({ unread: -1, items: [] })) });
    await expect(inboxClient(p).load()).rejects.toMatchObject({ code: 'failed' });
  });

  it('refuses a marked notice that breaks the contract', async () => {
    const p = port({ mark: jest.fn(async () => row({ destination: 'https://evil.example' })) });
    await expect(inboxClient(p).mark(row().id as string, true)).rejects.toBeInstanceOf(InboxError);
  });

  it('refuses a negative mark-all count', async () => {
    const p = port({ markAll: jest.fn(async () => -1) });
    await expect(inboxClient(p).markAll()).rejects.toMatchObject({ code: 'failed' });
  });

  it('calls a lost connection offline and any other failure failed, keeping no server text', async () => {
    const offline = port({
      list: jest.fn(async () => Promise.reject(new TypeError('Network request failed'))),
    });
    await expect(inboxClient(offline).load()).rejects.toMatchObject({ code: 'offline' });
    const failed = port({
      mark: jest.fn(async () =>
        Promise.reject(Object.assign(new Error('server words'), { code: 'XX000' })),
      ),
    });
    const error = await inboxClient(failed)
      .mark(row().id as string, true)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'failed' });
    expect(String((error as Error).message)).not.toContain('server words');
  });
});
