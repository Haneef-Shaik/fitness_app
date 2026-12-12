import { notificationSchema, type AppNotification, type NotificationInbox } from '@fitlog/domain';
import { z } from 'zod';
import { requireBackend } from '@/lib/supabase';

// B-04 (SC-3): the member's inbox on the MB-7 server (supabase/migrations/20261215090100_mb7_inbox_reminders.sql):
// notifications_v1 lists notices newest first with the unread count; notification_mark_v1 marks one read or unread;
// notifications_mark_all_read_v1 marks all read. Every answer is parsed with the domain contract before it is shown.

const NETWORK = /network|fetch|timeout|timed out|offline|connection/i;
export const INBOX_PAGE = 50;
/** The inbox's shape, its notices checked one by one: a notice of a kind a later server adds is skipped, not fatal. */
const inboxSchema = z.strictObject({
  unread: z.number().int().min(0),
  items: z.array(z.unknown()),
});

export class InboxError extends Error {
  constructor(readonly code: 'offline' | 'failed') {
    super(`inbox:${code}`);
    this.name = 'InboxError';
  }
}
const asInboxError = (error: unknown) =>
  error instanceof InboxError
    ? error
    : new InboxError(
        NETWORK.test(
          error && typeof error === 'object' && 'message' in error ? String(error.message) : '',
        )
          ? 'offline'
          : 'failed',
      );

export interface InboxPort {
  list(limit: number): Promise<unknown>;
  mark(id: string, read: boolean): Promise<unknown>;
  markAll(): Promise<unknown>;
}

export function inboxClient(port: InboxPort) {
  const guarded =
    <A extends unknown[], T>(work: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      try {
        return await work(...args);
      } catch (error) {
        throw asInboxError(error);
      }
    };
  return {
    load: guarded(async (): Promise<NotificationInbox> => {
      const inbox = inboxSchema.parse(await port.list(INBOX_PAGE));
      const items = inbox.items.flatMap((item) => {
        const notice = notificationSchema.safeParse(item);
        return notice.success ? [notice.data] : [];
      });
      return { unread: inbox.unread, items };
    }),
    mark: guarded(
      async (id: string, read: boolean): Promise<AppNotification> =>
        notificationSchema.parse(await port.mark(id, read)),
    ),
    markAll: guarded(
      async (): Promise<number> =>
        z
          .number()
          .int()
          .min(0)
          .parse(await port.markAll()),
    ),
  };
}
export type InboxClient = ReturnType<typeof inboxClient>;

export function nativeInboxPort(): InboxPort {
  const ok = <T>({ data, error }: { data: T; error: unknown }) => {
    if (error) throw error;
    return data;
  };
  return {
    list: async (limit) => ok(await requireBackend().rpc('notifications_v1', { p_limit: limit })),
    mark: async (id, read) =>
      ok(await requireBackend().rpc('notification_mark_v1', { p_id: id, p_read: read })),
    markAll: async () => ok(await requireBackend().rpc('notifications_mark_all_read_v1')),
  };
}
