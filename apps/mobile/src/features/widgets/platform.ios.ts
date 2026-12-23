import { getCurrentLocale } from '@/lib/i18n';
import { iosTimeline, type IosWidgetProps } from './ios/timeline';
import { IOS_WIDGET } from './links';
import type { WidgetSnapshot } from './snapshot';

/**
 * iOS: expo-widgets. Its native module is loaded only when a widget is drawn, so a build without it (Expo Go, a test)
 * still starts. A failed draw is nothing to a publish; to a clear it is a failure, as the old figures may still show.
 */
export const canPinWidget: boolean = false;

interface TimelineWidget {
  updateTimeline(entries: { date: Date; props: IosWidgetProps }[]): void;
}
let widget: TimelineWidget | null = null;

function iosWidget(): TimelineWidget {
  if (widget) return widget;
  /* eslint-disable @typescript-eslint/no-require-imports -- loaded on first use, see above */
  const { createWidget } = require('expo-widgets') as typeof import('expo-widgets');
  const { fitLogWidgetLayout } =
    require('./ios/FitLogWidget') as typeof import('./ios/FitLogWidget');
  /* eslint-enable @typescript-eslint/no-require-imports */
  widget = createWidget<IosWidgetProps>(IOS_WIDGET, fitLogWidgetLayout);
  return widget;
}

export function registerWidgetTasks(): void {}

export async function redrawWidgets(snapshot: WidgetSnapshot | null): Promise<void> {
  iosWidget().updateTimeline(iosTimeline(snapshot, new Date(), getCurrentLocale()));
}

export async function pinWidget(): Promise<boolean> {
  return false;
}
