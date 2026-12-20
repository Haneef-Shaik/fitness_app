import type { ThemeColors } from '@/theme';

/**
 * The highlight behind selected text in a field. The figure keeps the ordinary text colour on top of it, so the highlight must be a
 * colour that text reads well on in both themes: the secondary container is a pale lime in the light theme and a dark olive in the dark
 * one (9:1 against the text in each). The primary colour is not: it is 2.0:1 against the text in the light theme and about 1.1:1 in the
 * dark one (QA-3.rest, found on the phone when the reps figure was tapped).
 */
export const selectionColor = (colors: Pick<ThemeColors, 'secondaryContainer'>): string =>
  colors.secondaryContainer;
