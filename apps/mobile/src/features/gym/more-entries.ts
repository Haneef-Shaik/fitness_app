import type { CopyKey } from '@/lib/i18n';
import { tabsFor } from '@/shell/tabs';
import type { StaffRole } from '@/shell/workspace';

export interface MoreEntry {
  readonly id: 'plans';
  readonly labelKey: CopyKey;
  readonly pathname: '/gym/[gymId]/plans';
}

/**
 * The entries More offers a staff role, built from the actions the shell's `more` tab holds for it: the one
 * permission matrix, so an entry the role may not use is absent here rather than hidden by a second check.
 * Entries are added as their screens ship; an action with no screen yet has no entry.
 */
export function moreEntries(role: StaffRole): readonly MoreEntry[] {
  const more = tabsFor({ kind: 'gym', gymId: '' }, role).find((tab) => tab.id === 'more');
  const actions = more?.actions ?? [];
  return actions.includes('plan.manage')
    ? [{ id: 'plans', labelKey: 'plans', pathname: '/gym/[gymId]/plans' }]
    : [];
}
