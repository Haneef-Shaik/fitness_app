/** AP-4: the diagram in words, which is its accessible text equivalent. */
import { formatCount, t, tf } from '@/lib/i18n';

const list = (names: readonly string[]) => names.join(', ');
const sentences = (parts: (string | false)[]) => parts.filter(Boolean).join(' ');
export const mainText = (names: readonly string[]) => tf('bodyMapMainList', { list: list(names) });
export const secondaryText = (names: readonly string[]) =>
  tf('bodyMapSecondaryList', { list: list(names) });
export const undrawnText = (names: readonly string[]) =>
  tf('bodyMapUndrawn', { list: list(names) });

export const roleText = (
  primary: readonly string[],
  secondary: readonly string[],
  undrawn: readonly string[],
) =>
  sentences([
    t('bodyMapLabel'),
    primary.length > 0 && mainText(primary),
    secondary.length > 0 && secondaryText(secondary),
    undrawn.length > 0 && undrawnText(undrawn),
  ]);

export const volumeText = (
  muscles: readonly { muscle: string; workingSets: number }[],
  undrawn: readonly string[],
) =>
  sentences([
    t('bodyMapVolumeLabel'),
    ...muscles
      .filter((m) => m.workingSets > 0)
      .map((m) =>
        tf('bodyMapRow', { muscle: m.muscle, sets: formatCount('workingSetCount', m.workingSets) }),
      ),
    undrawn.length > 0 && undrawnText(undrawn),
  ]);
