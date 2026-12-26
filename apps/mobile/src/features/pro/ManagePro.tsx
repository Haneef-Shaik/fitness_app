import { View } from 'react-native';
import type { ProStatus } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatTime, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ShapeBadge, WavyProgress } from '@/ui';
import { dayOf } from './model';
import type { Pro } from './use-pro';

const TITLES = {
  trial_active: 'proTrialActive',
  pro_active: 'proActive',
  grace: 'proGrace',
} as const;

function StateCard({ status }: { status: ProStatus }) {
  const { theme } = useTheme();
  const { profile } = useMember();
  const { state, source, expiresAt, graceUntil, willRenew } = status.entitlement;
  const date =
    state === 'grace' && graceUntil
      ? tf('proGraceUntil', { date: dayOf(graceUntil, profile.timezone) })
      : expiresAt
        ? tf(willRenew ? 'proRenewsOn' : 'proEndsOn', { date: dayOf(expiresAt, profile.timezone) })
        : null;
  return (
    <Card tone="accent" radius="hero">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        <ShapeBadge
          icon={state === 'grace' ? 'warning' : 'check'}
          shape="cookie12"
          tone="tonal"
          size={theme.dimensions.heroArt}
        />
        <View style={{ flex: 1, gap: theme.spacing.xs }}>
          <AppText variant="headline">
            {t(TITLES[state as keyof typeof TITLES] ?? 'proActive')}
          </AppText>
          {date && <AppText>{date}</AppText>}
          {source === 'grant' && <AppText>{t('proGranted')}</AppText>}
        </View>
      </View>
    </Card>
  );
}

function Usage({ allowance }: { allowance: ProStatus['allowance'] }) {
  const { profile } = useMember();
  const rows = [
    { key: 'proUsageText', counts: allowance.text },
    { key: 'proUsagePhoto', counts: allowance.photo },
  ] as const;
  return (
    <Card>
      <AppText variant="titleMedium">{t('proUsageTitle')}</AppText>
      {rows.map(({ key, counts }) => {
        const words = tf(key, { used: String(counts.used), limit: String(counts.limit) });
        return (
          <View key={key}>
            <AppText>{words}</AppText>
            <WavyProgress
              variant="linear"
              value={counts.limit ? counts.used / counts.limit : 0}
              label={words}
              valueText={words}
            />
          </View>
        );
      })}
      <AppText variant="caption" tone="muted">
        {tf('proUsageReset', {
          time: formatTime(allowance.resetsAt, profile.timezone),
        })}
      </AppText>
    </Card>
  );
}

/** P-03: what the server says the member has, today's use, and where the store subscription is managed. */
export function ManagePro({ pro, status }: { pro: Pro; status: ProStatus }) {
  return (
    <>
      <StateCard status={status} />
      <Usage allowance={status.allowance} />
      {/* Also for a support grant: the server names what decides the state, and a store subscription may still charge. */}
      {pro.manageUrl && <AppButton label={t('proManage')} onPress={() => void pro.manage()} />}
      {pro.canRestore && (
        <AppButton
          label={t('proRestore')}
          variant="outline"
          loading={pro.busy === 'restore'}
          onPress={() => void pro.restore()}
        />
      )}
    </>
  );
}
