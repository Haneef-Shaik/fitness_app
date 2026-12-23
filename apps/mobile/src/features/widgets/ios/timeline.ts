import { localDayRange } from '@fitlog/domain';
import type { Locale } from '@/lib/i18n';
import { typeScale } from '@/theme/tokens';
import { WIDGET_PALETTES, type WidgetPalette } from '../android/palette';
import { WIDGET_LINKS } from '../links';
import type { WidgetSnapshot } from '../snapshot';
import { widgetView, type WidgetView } from '../view';

// iOS draws from a timeline it holds itself, with the app closed. The props carry finished words for both surfaces, so
// the widget extension decides nothing about privacy or staleness: it picks the surface it is on. WidgetKit keeps the
// timeline in the app group, outside the encrypted store: one day's words, replaced on sign-out like the widget itself.

// The extension cannot import the theme, so the layout is handed its type sizes with the words.
const TYPE_SIZES = {
  title: typeScale.titleMedium.fontSize,
  body: typeScale.bodySmall.fontSize,
  label: typeScale.labelSmall.fontSize,
  workout: typeScale.titleMedium.fontSize,
  lockWorkout: typeScale.titleSmall.fontSize,
  amount: typeScale.numberSmall.fontSize,
  lockAmount: typeScale.numberXS.fontSize,
} as const;

export interface IosWidgetProps {
  readonly home: WidgetView;
  readonly lock: WidgetView;
  /** The member has not chosen to show details on a locked phone: the figures are marked for redaction. */
  readonly redact: boolean;
  readonly links: typeof WIDGET_LINKS;
  readonly colors: { readonly light: WidgetPalette; readonly dark: WidgetPalette };
  readonly sizes: { readonly [Name in keyof typeof TYPE_SIZES]: number };
}

export interface IosTimelineEntry {
  readonly date: Date;
  readonly props: IosWidgetProps;
}

function propsAt(snapshot: WidgetSnapshot | null, at: Date, locale: Locale): IosWidgetProps {
  return {
    home: widgetView(snapshot, 'home', at, locale),
    lock: widgetView(snapshot, 'lock', at, locale),
    redact: !snapshot?.lockDetails,
    links: WIDGET_LINKS,
    colors: WIDGET_PALETTES,
    sizes: TYPE_SIZES,
  };
}

/** Now, and the member's next midnight, when WidgetKit drops the day's figures without the app running. */
export function iosTimeline(
  snapshot: WidgetSnapshot | null,
  now: Date,
  fallbackLocale: Locale,
): IosTimelineEntry[] {
  const current = { date: now, props: propsAt(snapshot, now, fallbackLocale) };
  if (!snapshot) return [current];
  // The day's end, not "00:00": some zones skip that minute when their clocks change.
  const midnight = new Date(localDayRange(snapshot.date, snapshot.timezone).end);
  if (midnight.getTime() <= now.getTime()) return [current];
  return [current, { date: midnight, props: propsAt(snapshot, midnight, fallbackLocale) }];
}
