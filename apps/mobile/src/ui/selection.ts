import { Platform } from 'react-native';
import type { ThemeColors } from '@/theme';

/**
 * The highlight behind selected text in a field. The figure keeps the ordinary text colour on top of it, so on Android, where the colour
 * is drawn opaque behind the text, it must be one that text reads well on in both themes: the secondary container is a pale lime in the
 * light theme and a dark olive in the dark one (9:1 against the text in each). The primary colour is not: it is 2.0:1 against the text in
 * the light theme and about 1.1:1 in the dark one (QA-3.rest, found on the phone when the reps figure was tapped).
 * On iOS the same prop also tints the caret and the drag handles and the highlight is translucent, so the primary colour stays there:
 * a pale container would make the caret all but invisible.
 */
export const selectionColor = (
  colors: Pick<ThemeColors, 'secondaryContainer' | 'primary'>,
  os: string = Platform.OS,
): string => (os === 'android' ? colors.secondaryContainer : colors.primary);
