'use no memo';
import type { Locale } from '@/lib/i18n';
import { LOCK_WIDGET } from '../links';
import type { WidgetSnapshot } from '../snapshot';
import { widgetView } from '../view';
import { HomeWidget } from './HomeWidget';
import { LockWidget } from './LockWidget';
import { WIDGET_PALETTES } from './palette';

export interface WidgetSize {
  readonly width: number;
  readonly height: number;
}

/** One widget in both schemes, as the library takes it; Android picks the one the phone is in. */
export function renderWidget(
  widgetName: string,
  snapshot: WidgetSnapshot | null,
  now: Date,
  size: WidgetSize,
  fallbackLocale: Locale,
) {
  const lock = widgetName === LOCK_WIDGET;
  const view = widgetView(snapshot, lock ? 'lock' : 'home', now, fallbackLocale);
  const locale = snapshot?.locale ?? fallbackLocale;
  const draw = (scheme: 'light' | 'dark') => {
    const skin = {
      palette: WIDGET_PALETTES[scheme],
      locale,
      width: size.width,
      height: size.height,
    };
    return lock ? <LockWidget view={view} skin={skin} /> : <HomeWidget view={view} skin={skin} />;
  };
  return { light: draw('light'), dark: draw('dark') };
}
