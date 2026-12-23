'use no memo';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { radius, typeScale as type } from '@/theme/tokens';
import { WIDGET_LINKS } from '../links';
import type { WidgetView } from '../view';
import type { WidgetSkin } from './HomeWidget';
import { widgetFonts } from './palette';

/** The states with no figures: not set up, a new day, or private on a lock screen. A tap opens Today. */
export function Notice({
  view,
  skin,
}: {
  view: Exclude<WidgetView, { kind: 'figures' }>;
  skin: WidgetSkin;
}) {
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  const small = skin.height < 100;
  const footer = view.kind === 'stale' ? view.updated : null;
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: WIDGET_LINKS.today }}
      accessibilityLabel={[view.title, view.hint, footer].filter(Boolean).join(', ')}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'center',
        backgroundColor: palette.accent,
        borderRadius: radius.card,
        paddingHorizontal: 18,
        paddingVertical: small ? 6 : 14,
      }}
    >
      <TextWidget
        text={view.title}
        maxLines={1}
        truncate="END"
        style={{
          fontSize: (small ? type.titleMedium : type.titleLarge).fontSize,
          fontFamily: font.bold,
          color: palette.onAccent,
        }}
      />
      <TextWidget
        text={view.hint}
        maxLines={2}
        truncate="END"
        style={{
          fontSize: type.bodyMedium.fontSize,
          fontFamily: font.regular,
          color: palette.onAccent,
        }}
      />
      {footer !== null && (
        <TextWidget
          text={footer}
          maxLines={2}
          truncate="END"
          style={{
            fontSize: type.labelSmall.fontSize,
            fontFamily: font.bold,
            color: palette.onAccent,
          }}
        />
      )}
    </FlexWidget>
  );
}
