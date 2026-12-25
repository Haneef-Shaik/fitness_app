import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import Constants from 'expo-constants';
import { useMember } from '@/data/MemberProvider';
import { clearLinkedGyms } from '@/data/gym-linked-cache';
import { gymOperations } from '@/data/gym-outbox';
import type { Profile } from '@/data/types';
import { signOutAndForget } from '@/features/auth/session-actions';
import { useReportProblem } from '@/features/report/report-context';
import { LANGUAGE_NAMES, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Header, Icon, ListRow, Screen } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { cancelWorkoutReminders } from './account-device';
import { clearExportFiles } from './export-bundle';
import {
  NO_STATUS,
  RowIcon,
  SettingsGroup,
  StatusLine,
  failedStatus,
  type ActionStatus,
} from './parts';

/** The app version from the build's config, as About and the hub show it. */
export function appVersion(): string {
  return Constants.expoConfig?.version ?? '';
}

export function unitsSummary(profile: Pick<Profile, 'weightUnit' | 'lengthUnit'>): string {
  if (profile.weightUnit === 'kg' && profile.lengthUnit === 'cm') return t('setUnitsMetric');
  if (profile.weightUnit === 'lb' && profile.lengthUnit === 'in') return t('setUnitsImperial');
  return t('setUnitsMixed');
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

interface Row {
  readonly title: string;
  readonly supporting: string;
  readonly icon: IconName;
  /** The screen the row opens, or what it does. */
  readonly opens: Href | (() => void);
}
interface Group {
  readonly title: string;
  readonly rows: readonly Row[];
}

/** Every settings screen, under the heading a member would look for it. */
function settingsGroups(
  profile: Pick<Profile, 'weightUnit' | 'lengthUnit' | 'locale' | 'timezone'>,
  report: (() => void) | null,
): readonly Group[] {
  return [
    {
      title: t('setGroupProfile'),
      rows: [
        {
          title: t('setEditProfile'),
          supporting: t('setRowProfileSub'),
          icon: 'person',
          opens: '/profile',
        },
        {
          title: t('setRowUnits'),
          supporting: tf('setRowUnitsSub', {
            units: unitsSummary(profile),
            language: LANGUAGE_NAMES[profile.locale],
            zone: profile.timezone,
          }),
          icon: 'settings',
          opens: '/units-language',
        },
        {
          title: t('workspaces'),
          supporting: t('setRowWorkspacesSub'),
          icon: 'home',
          opens: '/gyms',
        },
      ],
    },
    {
      title: t('setGroupTraining'),
      rows: [
        {
          title: t('setRowLogging'),
          supporting: t('setRowLoggingSub'),
          icon: 'fitness_center',
          opens: '/logging-preferences',
        },
        {
          title: t('nutritionTargets'),
          supporting: t('setRowTargetsSub'),
          icon: 'restaurant',
          opens: '/nutrition-targets',
        },
        {
          title: t('setRowAi'),
          supporting: t('setRowAiSub'),
          icon: 'psychology',
          opens: '/ai-permission',
        },
        {
          title: t('healthTitle'),
          supporting: t('healthRowSub'),
          icon: 'monitoring',
          opens: '/connected-apps',
        },
        {
          title: t('impTitle'),
          supporting: t('impRowSub'),
          icon: 'history',
          opens: '/import-history',
        },
      ],
    },
    {
      title: t('setGroupApp'),
      rows: [
        {
          title: t('setRowNotifications'),
          supporting: t('setRowNotificationsSub'),
          icon: 'notifications',
          opens: '/notification-settings',
        },
        {
          title: t('appearance'),
          supporting: t('setRowAppearanceSub'),
          icon: 'visibility',
          opens: '/appearance',
        },
        {
          title: t('widgetTitle'),
          supporting: t('widgetRowSub'),
          icon: 'smartphone',
          opens: '/widgets',
        },
        { title: t('proTitle'), supporting: t('proSettingsSub'), icon: 'star', opens: '/pro' },
      ],
    },
    {
      title: t('setGroupPrivacy'),
      rows: [
        {
          title: t('setRowAccount'),
          supporting: t('setRowAccountSub'),
          icon: 'password',
          opens: '/account-security',
        },
        {
          title: t('setRowPrivacy'),
          supporting: t('setRowPrivacySub'),
          icon: 'lock',
          opens: '/data-privacy',
        },
        { title: t('syncCentre'), supporting: t('setRowSyncSub'), icon: 'sync', opens: '/sync' },
      ],
    },
    {
      title: t('setGroupHelp'),
      rows: [
        ...(report
          ? [
              {
                title: t('reportTitle'),
                supporting: t('setRowReportSub'),
                icon: 'bug_report' as const,
                opens: report,
              },
            ]
          : []),
        {
          title: t('setRowAbout'),
          supporting: tf('setRowAboutSub', { version: appVersion() }),
          icon: 'info',
          opens: '/about',
        },
      ],
    },
  ];
}

/** K-01: the profile at the top, then the settings screens under short headings, then sign out. */
export function SettingsScreen() {
  const { profile, operations, store, data } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const report = useReportProblem();
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  const [busy, setBusy] = useState(false);
  const logged = (data.sessions ?? []).filter(
    (session) => session.status === 'completed' && session.deletedAt === null,
  ).length;

  async function signOut() {
    setStatus(NO_STATUS);
    const pending =
      operations.some((o) => o.status !== 'synced') ||
      gymOperations(store).some((o) => o.status !== 'confirmed');
    if (pending) {
      setStatus({ text: t('signOutPending'), tone: 'error' });
      return;
    }
    setBusy(true);
    try {
      // The next person on this phone gets no reminders for this account and finds no export zip, and no gym link is kept.
      await Promise.allSettled([
        cancelWorkoutReminders(),
        clearExportFiles(),
        clearLinkedGyms(store),
      ]);
      await signOutAndForget(profile.id);
    } catch {
      setStatus(failedStatus(t('setSignOutFailed')));
    } finally {
      setBusy(false);
    }
  }

  const groups = settingsGroups(profile, report);

  const stats = [
    { value: formatNumber(logged), label: t('setStatSessions') },
    { value: formatNumber(profile.weeklyGoal), label: t('setStatWeeklyGoal') },
  ];

  return (
    <Screen>
      <Header title={t('settings')} back />
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.lg,
          flexWrap: 'wrap',
        }}
      >
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={{
            width: theme.dimensions.heroArt,
            height: theme.dimensions.heroArt,
            borderRadius: theme.radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.colors.primaryContainer,
          }}
        >
          <AppText variant="headline" style={{ color: theme.colors.onPrimaryContainer }}>
            {initials(profile.displayName)}
          </AppText>
        </View>
        <AppText variant="headline" style={{ flexShrink: 1 }}>
          {profile.displayName}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
        {stats.map((stat) => (
          <Card key={stat.label} tone="high" radius="list" style={{ flexGrow: 1, flexBasis: 140 }}>
            <AppText variant="number">{stat.value}</AppText>
            <AppText variant="caption" tone="muted">
              {stat.label}
            </AppText>
          </Card>
        ))}
      </View>
      {groups.map((group) => (
        <SettingsGroup key={group.title} title={group.title}>
          {group.rows.map(({ opens, ...row }) => (
            <ListRow
              key={row.title}
              title={row.title}
              supporting={row.supporting}
              leading={<RowIcon name={row.icon} />}
              onPress={() => (typeof opens === 'function' ? opens() : router.push(opens))}
            />
          ))}
        </SettingsGroup>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('signOut')}
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={() => void signOut()}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          minHeight: theme.dimensions.touchTarget,
        }}
      >
        <Icon name="arrow_forward" role="error" size={theme.dimensions.icon} />
        <AppText tone="error" variant="titleMedium">
          {t('signOut')}
        </AppText>
      </Pressable>
      <StatusLine text={status.text} tone="error" reference={status.reference} />
    </Screen>
  );
}
