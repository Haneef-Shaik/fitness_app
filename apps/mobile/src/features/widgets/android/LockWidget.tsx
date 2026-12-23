'use no memo';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { radius, typeScale as type } from '@/theme/tokens';
import { WIDGET_LINKS } from '../links';
import type { WidgetView } from '../view';
import type { WidgetSkin } from './HomeWidget';
import { Notice } from './Notice';
import { widgetFonts } from './palette';

/** From this width, in dp, the figure is named as well. */
const NAMED = 250;

/** A compact row for the lock screen. With the member's choice off it only invites a tap (`view.kind` private). */
export function LockWidget({ view, skin }: { view: WidgetView; skin: WidgetSkin }) {
  if (view.kind !== 'figures') return <Notice view={view} skin={skin} />;
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  const { workout, protein } = view;
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: WIDGET_LINKS.today }}
      accessibilityLabel={view.spoken}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'center',
        backgroundColor: palette.card,
        borderRadius: radius.list,
        paddingHorizontal: 16,
        paddingVertical: 8,
      }}
    >
      {/* No `space-between`: the library makes it a second weighted child, which would cut the figure. */}
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row' }}>
        {/* The name gives way, never the figure beside it. */}
        <FlexWidget style={{ flex: 1, flexDirection: 'row', paddingRight: 8 }}>
          <TextWidget
            text={workout ? workout.title : view.date}
            maxLines={1}
            truncate="END"
            style={{
              fontSize: type.titleMedium.fontSize,
              fontFamily: font.bold,
              color: palette.ink,
            }}
          />
        </FlexWidget>
        {protein !== null && (
          <TextWidget
            text={skin.width >= NAMED ? `${protein.label} ${protein.amount}` : protein.amount}
            maxLines={1}
            style={{
              fontSize: type.numberSmall.fontSize,
              fontFamily: font.number,
              color: palette.ink,
            }}
          />
        )}
      </FlexWidget>
      <TextWidget
        text={[view.date, view.asOf].join(' · ')}
        maxLines={1}
        truncate="END"
        style={{
          fontSize: type.labelSmall.fontSize,
          fontFamily: font.regular,
          color: palette.muted,
        }}
      />
    </FlexWidget>
  );
}
