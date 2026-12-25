import { createContext, useContext, type ReactNode, type RefObject } from 'react';
import type { View } from 'react-native';

/** Draws something over one open window, given the view that holds everything in it. */
export type RenderWindowOverlay = (window: RefObject<View | null>) => ReactNode;

/**
 * What every `Sheet` and `Dialog` draws on top of its own content. Each is a native window above the screen, so nothing the
 * screen draws can reach over it. Null, the default, draws nothing.
 */
export const WindowOverlay = createContext<RenderWindowOverlay | null>(null);

/** The place in a window where the overlay is drawn: last, so it is on top. */
export function WindowOverlayOutlet({ window }: { window: RefObject<View | null> }) {
  return useContext(WindowOverlay)?.(window) ?? null;
}
