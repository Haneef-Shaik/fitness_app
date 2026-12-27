import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { PrivacyPolicyLink } from '@/features/legal/PrivacyPolicyLink';
import { useReportProblem } from '@/features/report/report-context';
import { t, tf } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Header, ListRow, Screen, ShapeBadge } from '@/ui';
import { loadNotices, type NoticePair } from './account-api';
import { RemoteView, RowIcon, useRemote } from './parts';
import { appVersion } from './SettingsScreen';

/** K-10 about (PRD 5.3): version, the terms and privacy versions, licences and support. */
export function AboutScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const { profile } = useMember();
  const remote = useRemote(loadNotices);
  const report = useReportProblem();
  return (
    <Screen>
      <Header title={t('setAboutTitle')} back />
      <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
        <ShapeBadge icon="fitness_center" shape="cookie12" tone="accent" />
        <AppText variant="headline">{t('setAppName')}</AppText>
        <AppText tone="muted">{tf('setVersion', { version: appVersion() })}</AppText>
      </View>
      {remote.data === null && remote.failure ? (
        <ErrorState referenceId={remote.failure.reference} onRetry={remote.reload} />
      ) : (
        <RemoteView remote={remote} timeZone={profile.timezone} loadingLabel={t('setAboutTitle')}>
          {(notices) => <Notices current={notices.current} accepted={notices.accepted} />}
        </RemoteView>
      )}
      <PrivacyPolicyLink />
      <ListRow
        title={t('setLicences')}
        supporting={t('setLicencesSub')}
        leading={<RowIcon name="info" />}
        onPress={() => router.push('/licences')}
      />
      <Card>
        <AppText variant="titleMedium">{t('setSupport')}</AppText>
        <AppText tone="muted">{t(report ? 'setSupportBody' : 'setSupportNone')}</AppText>
        {report && (
          <AppButton label={t('reportTitle')} variant="secondary" onPress={() => report()} />
        )}
      </Card>
    </Screen>
  );
}

function Notices({ current, accepted }: { current: NoticePair; accepted: NoticePair }) {
  const rows = [
    { key: 'terms', title: t('setTerms'), current: current.terms, accepted: accepted.terms },
    {
      key: 'privacy',
      title: t('setPrivacy'),
      current: current.privacy,
      accepted: accepted.privacy,
    },
  ];
  return (
    <>
      {rows.map((row) => (
        <Card key={row.key}>
          <AppText variant="titleMedium">{row.title}</AppText>
          {row.accepted && (
            <AppText tone="muted">{tf('setNoticeAccepted', { version: row.accepted })}</AppText>
          )}
          {row.current && (
            <AppText tone="muted">{tf('setNoticeCurrent', { version: row.current })}</AppText>
          )}
        </Card>
      ))}
    </>
  );
}
