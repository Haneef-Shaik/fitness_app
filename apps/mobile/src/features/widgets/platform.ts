import type { WidgetSnapshot } from './snapshot';

/** The web has no home-screen widgets. Android and iOS have their own platform files. */
export const canPinWidget: boolean = false;

export function registerWidgetTasks(): void {}

export async function redrawWidgets(_snapshot: WidgetSnapshot | null): Promise<void> {}

export async function pinWidget(): Promise<boolean> {
  return false;
}
