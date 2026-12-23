'use no memo';
import { FlexWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { radius, typeScale as type } from '@/theme/tokens';
import { WIDGET_LINKS } from '../links';
import type { ProteinView, WidgetView, WorkoutView } from '../view';
import { widgetFonts, type WidgetPalette } from './palette';
import { Notice } from './Notice';
import { ringSvg } from './ring';

export interface WidgetSkin {
  readonly palette: WidgetPalette;
  readonly locale: 'en' | 'hi';
  /** Dp, as the launcher gave the widget. */
  readonly width: number;
  readonly height: number;
}

const open = (uri: string) => ({ clickAction: 'OPEN_URI', clickActionData: { uri } });

function WorkoutPanel({ workout, skin }: { workout: WorkoutView; skin: WidgetSkin }) {
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  const short = skin.height < SHORT;
  return (
    <FlexWidget
      {...open(WIDGET_LINKS.train)}
      style={{
        flex: 3,
        height: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'center',
        backgroundColor: palette.accent,
        borderRadius: radius.list,
        paddingHorizontal: 14,
        paddingVertical: short ? 6 : 12,
      }}
    >
      <TextWidget
        text={workout.label}
        maxLines={1}
        truncate="END"
        style={{ fontSize: type.labelMedium.fontSize, fontFamily: font.bold, color: palette.onAccent }}
      />
      <TextWidget
        text={workout.title}
        maxLines={short ? 1 : 2}
        truncate="END"
        style={{
          fontSize: (short ? type.titleMedium : type.titleLarge).fontSize,
          fontFamily: font.bold,
          color: palette.onAccent,
        }}
      />
      {workout.detail !== null && (
        <TextWidget
          text={workout.detail}
          maxLines={1}
          truncate="END"
          style={{
            fontSize: type.bodyMedium.fontSize,
            fontFamily: font.regular,
            color: palette.onAccent,
          }}
        />
      )}
    </FlexWidget>
  );
}

function ProteinPanel({ protein, skin }: { protein: ProteinView; skin: WidgetSkin }) {
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  const short = skin.height < SHORT;
  const ring = short ? 48 : 76;
  return (
    <FlexWidget
      {...open(WIDGET_LINKS.food)}
      style={{
        flex: 2,
        height: 'match_parent',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: palette.raised,
        borderRadius: radius.list,
        padding: 6,
      }}
    >
      <OverlapWidget style={{ width: ring, height: ring }}>
        <SvgWidget
          svg={ringSvg(ring, protein.ratio, palette.track, palette.fill)}
          style={{ width: ring, height: ring }}
        />
        <FlexWidget
          style={{
            width: ring,
            height: ring,
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <TextWidget
            text={protein.amount}
            maxLines={1}
            allowFontScaling={false}
            style={{
              fontSize: (short ? type.numberXS : type.numberSmall).fontSize,
              fontFamily: font.number,
              color: palette.ink,
            }}
          />
        </FlexWidget>
      </OverlapWidget>
      <TextWidget
        text={protein.target ? `${protein.label} ${protein.target}` : protein.label}
        maxLines={1}
        truncate="END"
        style={{ fontSize: type.labelSmall.fontSize, fontFamily: font.bold, color: palette.ink }}
      />
      {protein.note !== null && !short && (
        <TextWidget
          text={protein.note}
          maxLines={2}
          truncate="END"
          style={{
            fontSize: type.labelSmall.fontSize,
            fontFamily: font.regular,
            color: palette.muted,
          }}
        />
      )}
    </FlexWidget>
  );
}

/** Below this height the widget drops to one line per panel. */
const SHORT = 130;

export function HomeWidget({ view, skin }: { view: WidgetView; skin: WidgetSkin }) {
  if (view.kind !== 'figures') return <Notice view={view} skin={skin} />;
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  return (
    <FlexWidget
      {...open(WIDGET_LINKS.today)}
      accessibilityLabel={view.spoken}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        backgroundColor: palette.card,
        borderRadius: radius.card,
        padding: 10,
        flexGap: 6,
      }}
    >
      <FlexWidget style={{ flex: 1, width: 'match_parent', flexDirection: 'row', flexGap: 6 }}>
        {view.workout !== null && <WorkoutPanel workout={view.workout} skin={skin} />}
        {view.protein !== null && <ProteinPanel protein={view.protein} skin={skin} />}
      </FlexWidget>
      <FlexWidget
        style={{
          width: 'match_parent',
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingHorizontal: 6,
        }}
      >
        <TextWidget
          text={view.date}
          maxLines={1}
          style={{ fontSize: type.labelSmall.fontSize, fontFamily: font.bold, color: palette.ink }}
        />
        <TextWidget
          text={view.asOf}
          maxLines={1}
          style={{
            fontSize: type.labelSmall.fontSize,
            fontFamily: font.regular,
            color: palette.muted,
          }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}
