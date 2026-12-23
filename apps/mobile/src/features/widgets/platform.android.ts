import {
  registerWidgetTaskHandler,
  requestPinWidget,
  requestWidgetUpdate,
} from 'react-native-android-widget';
import { getCurrentLocale } from '@/lib/i18n';
import { renderWidget } from './android/render';
import { HOME_WIDGET, WIDGET_NAMES } from './links';
import type { WidgetSnapshot } from './snapshot';
import { widgetTaskHandler } from './task-handler';

/** Android: react-native-android-widget (MIT). iOS has platform.ios.ts, the web has none. */
export const canPinWidget = true;

export function registerWidgetTasks(): void {
  registerWidgetTaskHandler((props) => widgetTaskHandler(props));
}

export async function redrawWidgets(snapshot: WidgetSnapshot | null): Promise<void> {
  const now = new Date();
  await Promise.all(
    WIDGET_NAMES.map((widgetName) =>
      requestWidgetUpdate({
        widgetName,
        renderWidget: (info) =>
          renderWidget(widgetName, snapshot, now, info, getCurrentLocale()),
      }),
    ),
  );
}

/** Asks the launcher to add the home-screen widget; false when it cannot be asked. */
export function pinWidget(): Promise<boolean> {
  return requestPinWidget({ widgetName: HOME_WIDGET });
}
