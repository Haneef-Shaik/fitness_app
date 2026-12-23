import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { getCurrentLocale } from '@/lib/i18n';
import { renderWidget } from './android/render';
import { readSnapshot } from './store';

/**
 * Draws a widget when Android asks: added, resized, or the half-hourly update, with the app closed. It reads only the
 * saved snapshot; taps open links natively and never reach here.
 */
export async function widgetTaskHandler(
  props: WidgetTaskHandlerProps,
  now: () => Date = () => new Date(),
): Promise<void> {
  if (props.widgetAction === 'WIDGET_DELETED') return;
  const snapshot = await readSnapshot();
  props.renderWidget(
    renderWidget(
      props.widgetInfo.widgetName,
      snapshot,
      now(),
      props.widgetInfo,
      getCurrentLocale(),
    ),
  );
}
