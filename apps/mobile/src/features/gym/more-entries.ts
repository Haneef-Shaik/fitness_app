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
  | '/gym/[gymId]/reports'
  | '/gym/[gymId]/dues'
  | '/gym/[gymId]/reconcile'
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
    | 'reports'
    | 'dues'
    | 'reconcile'
    | 'joinRequests'
    | 'programmes';
  readonly labelKey: CopyKey;
  readonly pathname: MorePath;
  readonly action: StaffAction;
}

const ENTRIES: readonly MoreEntry[] = [
  { id: 'plans', labelKey: 'plans', pathname: '/gym/[gymId]/plans', action: 'plan.manage' },
  {
    id: 'programmes',
    labelKey: 'gpEntry',
    pathname: '/gym/[gymId]/programmes',
    action: 'programme.offer',
  },
  { id: 'staff', labelKey: 'ownMoreStaff', pathname: '/gym/[gymId]/staff', action: 'staff.manage' },
  {
    id: 'coverage',
    labelKey: 'ownMoreCoverage',
    pathname: '/gym/[gymId]/coverage',
    action: 'gym.settings',
  },
  {
    id: 'export',
    labelKey: 'ownMoreExport',
    pathname: '/gym/[gymId]/export',
    action: 'export.all',
  },
  {
    id: 'import',
    labelKey: 'ownMoreImport',
    pathname: '/gym/[gymId]/import',
    action: 'member.import',
  },
  {
    id: 'reports',
    labelKey: 'ownMoreReports',
    pathname: '/gym/[gymId]/reports',
    action: 'report.view',
  },
  { id: 'dues', labelKey: 'ownMoreDues', pathname: '/gym/[gymId]/dues', action: 'report.view' },
  {
    id: 'joinRequests',
    labelKey: 'joinReqTitle',
    pathname: '/gym/[gymId]/join-requests',
    action: 'membership.approve',
  },
  {
    id: 'reconcile',
    labelKey: 'ownMoreReconcile',
    pathname: '/gym/[gymId]/reconcile',
    action: 'payment.record',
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
    pathname: '/gym/[gymId]/referrals',
    action: 'member.edit',
  },
];

/**
 * The entries More offers a staff role: each one only if the permission matrix (`canDo`, the same table the route
 * gate reads) gives the role the action behind it, so a screen the role may not open has no entry here at all.
 */
export function moreEntries(role: StaffRole): readonly MoreEntry[] {
  return ENTRIES.filter((entry) => canDo(role, entry.action));
}
