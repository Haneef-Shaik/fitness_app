import type { CopyKey } from '@/lib/i18n';
import { canDo, type StaffAction } from '@/shell/staff-actions';
import type { StaffRole } from '@/shell/workspace';

export type MorePath =
  | '/gym/[gymId]/challenges'
  | '/gym/[gymId]/referrals'
  | '/gym/[gymId]/plans'
  | '/gym/[gymId]/staff'
  | '/gym/[gymId]/coverage'
  | '/gym/[gymId]/export'
  | '/gym/[gymId]/import'
  | '/gym/[gymId]/join-requests'
  | '/gym/[gymId]/programmes';

export interface MoreEntry {
  readonly id:
    | 'challenges'
    | 'referrals'
    | 'plans'
    | 'staff'
    | 'coverage'
    | 'export'
    | 'import'
    | 'joinRequests'
    | 'programmes';
  readonly labelKey: CopyKey;
  /** Only where the name alone does not say what is inside. */
  readonly hintKey?: CopyKey;
  readonly pathname: MorePath;
  readonly action: StaffAction;
}
export interface MoreGroup {
  readonly id: 'members' | 'grow' | 'gym';
  readonly titleKey: CopyKey;
  readonly entries: readonly MoreEntry[];
}

/** Dues, reports and payments to check are in Money, where they are looked for; each screen is listed in one place. */
const GROUPS: readonly MoreGroup[] = [
  {
    id: 'members',
    titleKey: 'deskMoreMembers',
    entries: [
      {
        id: 'joinRequests',
        labelKey: 'joinReqTitle',
        pathname: '/gym/[gymId]/join-requests',
        action: 'membership.approve',
      },
      {
        id: 'import',
        labelKey: 'ownMoreImport',
        hintKey: 'ownMoreImportHint',
        pathname: '/gym/[gymId]/import',
        action: 'member.import',
      },
    ],
  },
  {
    id: 'grow',
    titleKey: 'deskMoreGrow',
    entries: [
      {
        id: 'programmes',
        labelKey: 'gpEntry',
        pathname: '/gym/[gymId]/programmes',
        action: 'programme.offer',
      },
      {
        id: 'challenges',
        labelKey: 'chlStaffTitle',
        pathname: '/gym/[gymId]/challenges',
        action: 'challenge.setup',
      },
      {
        id: 'referrals',
        labelKey: 'chlReferrals',
        hintKey: 'ownMoreReferralsHint',
        pathname: '/gym/[gymId]/referrals',
        action: 'member.edit',
      },
    ],
  },
  {
    id: 'gym',
    titleKey: 'deskMoreGym',
    entries: [
      { id: 'plans', labelKey: 'plans', pathname: '/gym/[gymId]/plans', action: 'plan.manage' },
      {
        id: 'staff',
        labelKey: 'ownMoreStaff',
        pathname: '/gym/[gymId]/staff',
        action: 'staff.manage',
      },
      {
        id: 'coverage',
        labelKey: 'ownMoreCoverage',
        hintKey: 'ownMoreCoverageHint',
        pathname: '/gym/[gymId]/coverage',
        action: 'gym.settings',
      },
      {
        id: 'export',
        labelKey: 'ownMoreExport',
        hintKey: 'ownMoreExportHint',
        pathname: '/gym/[gymId]/export',
        action: 'export.all',
      },
    ],
  },
];

/**
 * The entries More offers a staff role: each one only if the permission matrix (`canDo`, the same table the route
 * gate reads) gives the role the action behind it, so a screen the role may not open has no entry here at all.
 */
export function moreGroups(role: StaffRole): readonly MoreGroup[] {
  return GROUPS.map((group) => ({
    ...group,
    entries: group.entries.filter((entry) => canDo(role, entry.action)),
  })).filter((group) => group.entries.length > 0);
}
