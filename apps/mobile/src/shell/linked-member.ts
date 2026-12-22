import type { ShellValue } from './ShellProvider';

/**
 * The caller's member id at a gym they are linked to: from the live answer when the shell has it, otherwise from the links kept
 * on this phone (G19.app). A live answer always wins. For a member's own screens only; nothing about staff is read here.
 */
export function linkedMemberId(
  { gyms, cachedLinked }: Pick<ShellValue, 'gyms' | 'cachedLinked'>,
  gymId: string,
): string | null {
  const linked = gyms.status === 'ready' ? gyms.value.linked : cachedLinked;
  return linked?.get(gymId) ?? null;
}
