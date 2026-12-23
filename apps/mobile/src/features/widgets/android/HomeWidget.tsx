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

function WorkoutPanel({
  workout,
  skin,
  width,
}: {
  workout: WorkoutView;
  skin: WidgetSkin;
  width: PanelWidth;
}) {
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  return (
    <FlexWidget
      {...open(WIDGET_LINKS.train)}
      style={{
        width,
        height: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'center',
        backgroundColor: palette.accent,
        borderRadius: radius.list,
        paddingHorizontal: 12,
        paddingVertical: skin.height < SHORT ? 4 : skin.height < TALL ? 8 : 12,
      }}
    >
      <TextWidget
        text={workout.label}
        maxLines={1}
        truncate="END"
        style={{
          fontSize: type.labelMedium.fontSize,
          fontFamily: font.bold,
          color: palette.onAccent,
        }}
      />
      <TextWidget
        text={workout.title}
        maxLines={skin.height < TWO_LINES ? 1 : 2}
        truncate="END"
        style={{
          fontSize: (skin.height < TALL ? type.titleMedium : type.titleLarge).fontSize,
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

/**
 * The ring's size for the panel the launcher left, or null for no ring: a share the app cannot state (no target, a
 * partial total) draws none, and a small widget keeps the figure, its name and the target instead.
 */
function ringSize(protein: ProteinView, skin: WidgetSkin, width: number): number | null {
  if (protein.ratio === null) return null;
  // Less the widget's padding, the date line, the panel's padding and the two lines under the ring.
  const height = skin.height - 42 - 12 - 32;
  const size = Math.floor(Math.min(RING, width - 12, height));
  return size < SMALLEST_RING ? null : size;
}

type PanelWidth = number | 'match_parent';

/**
 * The library turns `flex` into a weight over the room the words leave, so a long line in one panel would take the
 * other's. Each panel is given its width: two fifths to protein when the two share the widget.
 */
function panelWidths(skin: WidgetSkin, both: boolean) {
  // The widget less its own padding.
  const inner = skin.width - 20;
  if (!both) return { workout: inner, protein: inner };
  const protein = Math.floor((inner - GAP) * 0.4);
  return { workout: inner - GAP - protein, protein };
}

function ProteinPanel({
  protein,
  skin,
  width,
}: {
  protein: ProteinView;
  skin: WidgetSkin;
  width: number;
}) {
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  const ring = ringSize(protein, skin, width);
  const small = ring === null ? skin.height < SHORT : ring < RING;
  const line = (text: string, colour: `#${string}` = palette.ink, family: string = font.bold) => (
    <TextWidget
      text={text}
      maxLines={1}
      truncate="END"
      style={{ fontSize: type.labelSmall.fontSize, fontFamily: family, color: colour }}
    />
  );
  const figure = (text: string) => (
    <TextWidget
      text={text}
      maxLines={1}
      allowFontScaling={false}
      style={{
        fontSize: (small ? type.numberXS : type.numberSmall).fontSize,
        fontFamily: font.number,
        color: palette.ink,
      }}
    />
  );
  return (
    <FlexWidget
      {...open(WIDGET_LINKS.food)}
      style={{
        width,
        height: 'match_parent',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: palette.raised,
        borderRadius: radius.list,
        padding: 6,
      }}
    >
      {ring === null ? (
        figure(protein.amount)
      ) : (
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
            {figure(protein.amount)}
          </FlexWidget>
        </OverlapWidget>
      )}
      {line(protein.label)}
      {protein.target !== null && line(protein.target, palette.muted, font.regular)}
      {protein.note !== null && ring === null && skin.height >= TWO_LINES && (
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

// Heights in dp. The declared minimum is 110; a OnePlus launcher gave the same 4 x 2 widget about 150.
/** Below this there is room for one line per panel. */
const SHORT = 130;
/** From this the workout's name may take two lines. */
const TWO_LINES = 145;
/** From this there is room for the large title. */
const TALL = 170;
const GAP = 6;
const RING = 76;
const SMALLEST_RING = 48;

export function HomeWidget({ view, skin }: { view: WidgetView; skin: WidgetSkin }) {
  if (view.kind !== 'figures') return <Notice view={view} skin={skin} />;
  const { palette, locale } = skin;
  const font = widgetFonts(locale);
  const widths = panelWidths(skin, view.workout !== null && view.protein !== null);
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
      <FlexWidget style={{ flex: 1, width: 'match_parent', flexDirection: 'row', flexGap: GAP }}>
        {view.workout !== null && (
          <WorkoutPanel workout={view.workout} skin={skin} width={widths.workout} />
        )}
        {view.protein !== null && (
          <ProteinPanel protein={view.protein} skin={skin} width={widths.protein} />
        )}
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
