import { useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { Header, Screen, StatePanel } from '@/ui';

/**
 * B-04 notifications. The inbox itself (records, reminders, gym messages) is not served to the app yet, so this screen
 * shows its honest empty and offline states and the way to reminder settings; it never shows sample messages.
 */
export function NotificationsScreen() {
  const { profile, offline } = useMember();
  const router = useRouter();
  return (
    <Screen>
      <Header
        title={t('notificationsTitle')}
        back
        action={t('settings')}
        onAction={() => router.push('/settings')}
      />
      <CachedContent
        staleReason={offline ? 'offline' : null}
        lastUpdated={null}
        timeZone={profile.timezone}
      >
        <StatePanel
          kind="empty"
          icon="notifications"
          title={t('notificationsEmpty')}
          body={t('notificationsEmptyBody')}
          action={{ label: t('notificationsSettings'), onPress: () => router.push('/settings') }}
        />
      </CachedContent>
    </Screen>
  );
}
