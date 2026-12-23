import type { ComponentProps } from 'react';
import type { NativeTabs } from 'expo-router/unstable-native-tabs';
import type { CopyKey } from '@/lib/i18n';
import type { momentumAssets } from '@/ui/momentum-assets';
import { canDo, type StaffAction } from './staff-actions';
import { parseStaffRole, type GymTabState, type Workspace } from './workspace';

export type TabId =
  | 'today'
  | 'train'
  | 'food'
  | 'progress'
  | 'gym'
  | 'members'
  | 'money'
  | 'visits'
  | 'more';

type NativeIconProps = ComponentProps<typeof NativeTabs.Trigger.Icon>;
/** One prop's type across the icon props union, which holds `sf`, `md` and `src` in different members. */
type IconProp<U, K extends string> = U extends unknown
  ? K extends keyof U
    ? NonNullable<U[K]>
    : never
  : never;

export interface ShellTab {
  readonly id: TabId;
  /** The route file name inside the tab group: `today` is `today.tsx`. */
  readonly route: string;
  readonly labelKey: CopyKey;
  /** SF Symbol and Material Symbol names for the native tab bar (iOS and Android). */
  readonly sf: IconProp<NativeIconProps, 'sf'>;
  readonly md: IconProp<NativeIconProps, 'md'>;
  /** The bundled Momentum icon for the JavaScript tab bar (web). */
  readonly asset: keyof typeof momentumAssets;
  /** The staff actions this tab offers the role, already filtered by the permission matrix. */
  readonly actions: readonly StaffAction[];
}

interface TabDefinition extends Omit<ShellTab, 'actions' | 'route'> {
  readonly actions?: readonly StaffAction[];
}

const define = (tab: TabDefinition): ShellTab => ({
  ...tab,
  route: tab.id,
  actions: tab.actions ?? [],
});

const TODAY: TabDefinition = {
  id: 'today',
  labelKey: 'today',
  sf: 'house',
  md: 'home',
  asset: 'imgIconHomeFill',
};
const today = define(TODAY);
const train = define({
  id: 'train',
  labelKey: 'train',
  sf: 'dumbbell',
  md: 'exercise',
  asset: 'imgIconExercise',
});
const food = define({
  id: 'food',
  labelKey: 'food',
  sf: 'fork.knife',
  md: 'restaurant',
  asset: 'imgIconRestaurant',
});
const progress = define({
  id: 'progress',
  labelKey: 'progress',
  sf: 'chart.xyaxis.line',
  md: 'monitoring',
  asset: 'imgIconMonitoring',
});
const gym = define({
  id: 'gym',
  labelKey: 'gym',
  sf: 'person.crop.rectangle',
  md: 'card_membership',
  asset: 'imgIconCardMembership',
});
const joinGym: ShellTab = { ...gym, labelKey: 'joinGym' };

const STAFF_TABS: readonly TabDefinition[] = [
  // Today carries the calls entry (G20.app); `tabsFor` drops it for a role the matrix withholds it from.
  { ...TODAY, actions: ['retention.follow_up'] },
  {
    id: 'members',
    labelKey: 'members',
    sf: 'person.2',
    md: 'groups',
    asset: 'imgGymGroups',
    actions: [
      'member.create',
      'member.edit',
      'member.import',
      'member.archive',
      'member.invite',
      'membership.issue',
      'membership.renew',
      'membership.freeze',
      'membership.cancel',
      'membership.approve',
      'membership.request',
    ],
  },
  {
    id: 'money',
    labelKey: 'money',
    sf: 'indianrupeesign',
    md: 'currency_rupee',
    asset: 'imgGymRupee',
    actions: [
      'payment.record',
      'receipt.view',
      'charge.reverse',
      'charge.refund',
      'charge.adjust',
      'report.view',
    ],
  },
  {
    id: 'visits',
    labelKey: 'visits',
    sf: 'qrcode.viewfinder',
    md: 'qr_code_scanner',
    asset: 'imgGymVisits',
    actions: ['visit.view', 'visit.mark', 'visit.import', 'visit.review'],
  },
  {
    id: 'more',
    labelKey: 'more',
    sf: 'ellipsis',
    md: 'more_horiz',
    asset: 'imgGymMore',
    actions: [
      'plan.manage',
      'programme.offer',
      'challenge.setup',
      'challenge.attendance',
      'gym.settings',
      'staff.manage',
      'gym.offboard',
      'export.all',
    ],
  },
];

function staffTabsFor(role: string): readonly ShellTab[] {
  if (!parseStaffRole(role)) return [];
  return STAFF_TABS.map((tab) =>
    define({ ...tab, actions: (tab.actions ?? []).filter((action) => canDo(role, action)) }),
  );
}

function memberTabsFor(gymState: GymTabState): readonly ShellTab[] {
  const base = [today, train, food, progress];
  if (gymState === 'hidden') return base;
  return [...base, gymState === 'unlinked' ? joinGym : gym];
}

/**
 * The one seam that decides which tabs a workspace shows (DS-5, PRD 19.1). Both tab layouts, on Android
 * and iOS and on the web, render exactly what this returns.
 *
 * - Personal workspace: Today, Train, Food, Progress, and Gym only once the pilot is enabled (labelled
 *   Join gym when the member has no linked gym). The role is irrelevant here: a gym role never changes
 *   what the personal workspace shows, and never grants access to it.
 * - Gym workspace: Today, Members, Money, Visits, More for owner, manager and front desk, each tab carrying
 *   only the actions the role may take. Any other role (a member, a retired trainer role, a typo) gets
 *   no tabs, so the caller sends it back to its own workspace.
 */
export function tabsFor(workspace: Workspace, role: string): readonly ShellTab[] {
  return workspace.kind === 'personal' ? memberTabsFor(workspace.gym) : staffTabsFor(role);
}
