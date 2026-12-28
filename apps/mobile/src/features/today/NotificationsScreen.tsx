import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { AppNotification, NotificationInbox } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { inboxClient, InboxError, nativeInboxPort, type InboxClient } from '@/data/notifications';
import { formatDateTime, t, tf, type CopyKey } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Header, Screen, StatePanel } from '@/ui';
import { INBOX, noticeRoute, noticeText } from './notification-text';

type Loaded = { inbox: NotificationInbox; at: Date };
type State =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'error' }
  | ({ status: 'ready' } & Loaded);

/**
 * B-04 notifications (PRD 19.2 B; MB-7 inbox). Notices are listed newest first; unread ones say so in words. Opening one
 * marks it read and goes to its destination; each can be marked read or unread, or all read at once. Nothing is invented:
 * a new member sees an empty inbox. The list loaded stays on screen when the phone goes offline, with its load time.
 */
export function NotificationsScreen({ inbox: given }: { inbox?: InboxClient }) {
  const inbox = useMemo(() => given ?? inboxClient(nativeInboxPort()), [given]);
  const { profile, offline } = useMember();
  const router = useRouter();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    inbox.load().then(
      (loaded) => {
        if (active) setState({ status: 'ready', inbox: loaded, at: new Date() });
      },
      (error: unknown) => {
        if (!active) return;
        const code = error instanceof InboxError ? error.code : 'failed';
        setState((s) =>
          s.status === 'ready' ? s : { status: code === 'offline' ? 'offline' : 'error' },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [inbox, attempt]);
  const reload = () => {
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    setAttempt((n) => n + 1);
  };

  /** Applies a changed notice to the list on screen. The unread count is the server's total (older notices may not be
   * loaded), so it moves by one when this notice's read state changed. */
  const replace = (changed: AppNotification) =>
    setState((s) => {
      if (s.status !== 'ready') return s;
      const before = s.inbox.items.find((i) => i.id === changed.id);
      const step = !before || before.read === changed.read ? 0 : changed.read ? -1 : 1;
      const items = s.inbox.items.map((i) => (i.id === changed.id ? changed : i));
      return { ...s, inbox: { items, unread: Math.max(0, s.inbox.unread + step) } };
    });

  async function mark(notice: AppNotification, read: boolean) {
    setProblem(null);
    try {
      replace(await inbox.mark(notice.id, read));
      return true;
    } catch {
      setProblem('connectionActionFailed');
      return false;
    }
  }
  async function open(notice: AppNotification) {
    if (!notice.read && !(await mark(notice, true))) return;
    const route = noticeRoute(notice.destination);
    if (route && route !== INBOX) router.push(route);
  }
  async function markAll() {
    setProblem(null);
    try {
      await inbox.markAll();
      setState((s) =>
        s.status === 'ready'
          ? { ...s, inbox: { unread: 0, items: s.inbox.items.map((i) => ({ ...i, read: true })) } }
          : s,
      );
    } catch {
      setProblem('connectionActionFailed');
    }
  }

  const unread = state.status === 'ready' ? state.inbox.unread : 0;
  return (
    <Screen>
      <Header
        title={t('notificationsTitle')}
        back
        {...(unread > 0
          ? { action: t('notificationsMarkAll'), onAction: () => void markAll() }
          : {})}
      />
      {state.status === 'loading' && <StatePanel kind="loading" title={t('loadingData')} />}
      {state.status === 'offline' && (
        <StatePanel
          kind="error"
          icon="cloud_off"
          announce={false}
          title={t('notificationsOfflineTitle')}
          body={t('notificationsOfflineBody')}
          action={{ label: t('retry'), onPress: reload }}
        />
      )}
      {state.status === 'error' && (
        <StatePanel
          kind="error"
          title={t('notificationsLoadFailed')}
          action={{ label: t('retry'), onPress: reload }}
        />
      )}
      {state.status === 'ready' && (
        <CachedContent
          staleReason={offline ? 'offline' : null}
          lastUpdated={state.at}
          timeZone={profile.timezone}
        >
          {problem && (
            <AppText tone="error" accessibilityLiveRegion="polite">
              {t(problem)}
            </AppText>
          )}
          {state.inbox.items.length === 0 ? (
            <StatePanel
              kind="empty"
              icon="notifications"
              title={t('notificationsEmpty')}
              body={t('notificationsEmptyBody')}
              action={{
                label: t('notificationsSettings'),
                onPress: () => router.push('/settings'),
              }}
            />
          ) : (
            <>
              {unread > 0 && (
                <AppText tone="muted">{tf('notificationsUnreadCount', { count: unread })}</AppText>
              )}
              {state.inbox.items.map((notice) => (
                <Notice
                  key={notice.id}
                  notice={notice}
                  timeZone={profile.timezone}
                  onOpen={() => void open(notice)}
                  onToggle={() => void mark(notice, !notice.read)}
                />
              ))}
              <AppButton
                label={t('notificationsSettings')}
                variant="outline"
                onPress={() => router.push('/settings')}
              />
            </>
          )}
        </CachedContent>
      )}
    </Screen>
  );
}

function Notice({
  notice,
  timeZone,
  onOpen,
  onToggle,
}: {
  notice: AppNotification;
  timeZone: string;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const { theme } = useTheme();
  const copy = noticeText(notice);
  return (
    <Card tone={notice.read ? 'surface' : 'high'}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={{ gap: theme.spacing.xs }}>
        {!notice.read && (
          <AppText variant="label" tone="accent">
            {t('notificationsUnread')}
          </AppText>
        )}
        <AppText variant="titleMedium" testID={`notice-title-${notice.id}`}>
          {copy.title}
        </AppText>
        <AppText variant="bodyMedium" tone="muted">
          {copy.body}
        </AppText>
        <AppText variant="caption" tone="muted">
          {formatDateTime(notice.createdAt, timeZone)}
        </AppText>
      </Pressable>
      <View style={{ alignItems: 'flex-start' }}>
        <AppButton
          label={notice.read ? t('notificationsMarkUnread') : t('notificationsMarkRead')}
          variant="outline"
          onPress={onToggle}
        />
      </View>
    </Card>
  );
}
