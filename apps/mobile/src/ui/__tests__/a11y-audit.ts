/**
 * QA-3 box 2: the checks a screen reader and a large system text size depend on, read off a rendered screen. They stand in
 * for TalkBack and 200% text only as far as a jest render can: the node tree it is given (a role and a name on every
 * control, 48 dp to press) and how text is sized. The device notes in docs/evidence/a11y-audit.md say what jest cannot show.
 */
import { screen } from '@testing-library/react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { iconFontFile } from '@/theme/tokens';
import { flat, isText } from './kit-harness';

const CONTROL_ROLES = new Set(['button', 'link', 'switch', 'checkbox', 'radio', 'tab', 'menuitem']);

const isControl = (node: ReactTestInstance) =>
  typeof node.type === 'string' &&
  node.props.accessible !== false &&
  CONTROL_ROLES.has(String(node.props.accessibilityRole ?? node.props.role ?? ''));

/** The words a screen reader reads for a control: its label, or the text drawn inside it (icon glyphs and text marked `accessible={false}` excluded). */
export function accessibleName(node: ReactTestInstance): string {
  const label = node.props.accessibilityLabel ?? node.props['aria-label'];
  if (typeof label === 'string' && label.trim() !== '') return label.trim();
  return node
    .findAll(
      (n) =>
        isText(n) &&
        n.props.accessible !== false &&
        flat(n.props.style).fontFamily !== iconFontFile,
    )
    .map((n) => [n.props.children].flat().join(''))
    .join(' ')
    .trim();
}

export function controls(): ReactTestInstance[] {
  return screen.UNSAFE_root.findAll(isControl);
}

/** Controls a screen reader would read with no name (it would say only "button"). */
export function unnamedControls(): string[] {
  return controls()
    .filter((node) => accessibleName(node) === '')
    .map((node) => `${String(node.props.accessibilityRole)}#${String(node.props.testID ?? '?')}`);
}

/**
 * Controls whose pressable area is under `min` dp, by a fixed or minimum height or width in the style. A button must declare its
 * height (a button with no minimum is read as 0); a link or card that takes its height from its content, and a control that fills
 * the row's width, is not held to a declared size.
 */
export function smallControls(min: number): string[] {
  return controls()
    .filter((node) => {
      const style = flat(node.props.style);
      const height = Number(
        style.minHeight ??
          style.height ??
          (node.props.accessibilityRole === 'button' ? 0 : Infinity),
      );
      const width = Number(style.minWidth ?? style.width ?? Infinity);
      const slop = node.props.hitSlop as number | { top?: number; bottom?: number } | undefined;
      const extra = typeof slop === 'number' ? slop * 2 : (slop?.top ?? 0) + (slop?.bottom ?? 0);
      return height + extra < min || width < min;
    })
    .map((node) => `${accessibleName(node)} (${String(node.props.accessibilityRole)})`);
}

/** The largest font size drawn by any non-icon text, and the number of text nodes with a fixed line height under the size. */
export function textSizes(): { sizes: number[]; clipped: string[] } {
  const texts = screen.UNSAFE_root.findAll(
    (n) => isText(n) && flat(n.props.style).fontFamily !== iconFontFile,
  );
  const sizes = texts.map((n) => Number(flat(n.props.style).fontSize));
  const clipped = texts
    .filter((n) => {
      const s = flat(n.props.style);
      return Number(s.lineHeight) < Number(s.fontSize);
    })
    .map((n) => [n.props.children].flat().join(''));
  return { sizes, clipped };
}

/** Pressable elements a screen reader would read as plain text, because they carry no role. */
export function pressablesWithoutRole(): string[] {
  return screen.UNSAFE_root.findAll(
    (node) =>
      typeof node.type === 'string' &&
      node.props.accessible !== false &&
      typeof node.props.onClick === 'function' &&
      !(node.props.accessibilityRole ?? node.props.role),
  ).map((node) => accessibleName(node) || String(node.props.testID ?? '?'));
}
