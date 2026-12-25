/** A condensed bold digit is about half its size wide; a decimal mark about half a digit. */
const DIGIT_EM = 0.52;

const unitsOf = (text: string) =>
  [...text].reduce((sum, c) => sum + (c === '.' || c === ',' ? 0.5 : 1), 0);

/** The width of a figure with a little air for the caret. A browser's text field keeps its own width, so it is told. */
export const figureWidth = (style: { fontSize?: number }, text: string): number =>
  Math.ceil((unitsOf(text) + 0.4) * DIGIT_EM * (style.fontSize ?? 0));

/** The text style shrunk, if it must, so that the whole figure fits `room` (dp). Never grown. */
export function fitFigure<T extends { fontSize?: number; lineHeight?: number }>(
  style: T,
  text: string,
  room: number,
): T {
  const units = unitsOf(text);
  const { fontSize, lineHeight } = style;
  if (!fontSize || room <= 0 || units * DIGIT_EM * fontSize <= room) return style;
  const size = Math.floor(room / (units * DIGIT_EM));
  return {
    ...style,
    fontSize: size,
    ...(lineHeight ? { lineHeight: Math.ceil((lineHeight / fontSize) * size) } : {}),
  };
}
