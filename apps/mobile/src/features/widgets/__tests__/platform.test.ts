/** AP-8: what a publish draws on each platform, and that the app's entry registers the Android redraw task. */
import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree';
import { registerWidgetTaskHandler, requestWidgetUpdate } from 'react-native-android-widget';
import { createWidget } from 'expo-widgets';
import { HOME_WIDGET, IOS_WIDGET, LOCK_WIDGET } from '../links';
import * as android from '../platform.android';
import * as ios from '../platform.ios';
import type { WidgetSnapshot } from '../snapshot';
import { NOW, TODAY, USER, ZONE } from './fixtures';

jest.mock('react-native-android-widget', () => ({
  FlexWidget: jest.requireActual('react-native-android-widget/src/widgets/FlexWidget').FlexWidget,
  TextWidget: jest.requireActual('react-native-android-widget/src/widgets/TextWidget').TextWidget,
  SvgWidget: jest.requireActual('react-native-android-widget/src/widgets/SvgWidget').SvgWidget,
  OverlapWidget: jest.requireActual('react-native-android-widget/src/widgets/OverlapWidget')
    .OverlapWidget,
  registerWidgetTaskHandler: jest.fn(),
  requestPinWidget: jest.fn(async () => true),
  requestWidgetUpdate: jest.fn(async () => {}),
}));
const mockTimeline = jest.fn();
jest.mock('expo-widgets', () => ({
  createWidget: jest.fn(() => ({ updateTimeline: mockTimeline })),
}));
jest.mock('expo-router/entry', () => ({}));

const snapshot: WidgetSnapshot = {
  version: 1,
  userId: USER,
  date: TODAY,
  timezone: ZONE,
  locale: 'en',
  asOf: NOW.toISOString(),
  workout: { state: 'planned', name: 'Leg day', exercises: 3 },
  protein: { grams: 86, target: 140, incomplete: false },
  lockDetails: false,
};

beforeEach(() => jest.useFakeTimers().setSystemTime(NOW));
afterEach(() => jest.useRealTimers());

async function drawn(next: WidgetSnapshot | null) {
  jest.mocked(requestWidgetUpdate).mockClear();
  await android.redrawWidgets(next);
  return Object.fromEntries(
    jest.mocked(requestWidgetUpdate).mock.calls.map(([request]) => {
      const both = request.renderWidget({ width: 320, height: 150 } as never) as unknown as {
        light: Parameters<typeof buildWidgetTree>[0];
      };
      return [request.widgetName, JSON.stringify(buildWidgetTree(both.light))];
    }),
  );
}

describe('Android', () => {
  it('redraws both widgets, each with its own layout', async () => {
    const trees = await drawn(snapshot);
    expect(Object.keys(trees).sort()).toEqual([LOCK_WIDGET, HOME_WIDGET].sort());
    expect(trees[HOME_WIDGET]).toContain('Leg day');
    expect(trees[LOCK_WIDGET]).toContain('Tap to see today');
    expect(trees[LOCK_WIDGET]).not.toContain('Leg day');
  });

  it('draws both neutral when there is nothing to show', async () => {
    const trees = await drawn(null);
    for (const name of [HOME_WIDGET, LOCK_WIDGET]) {
      expect(trees[name]).toContain('Open FitLog to set up');
      expect(trees[name]).not.toContain('Leg day');
    }
  });

  it('registers the handler for redraws made with the app closed', () => {
    android.registerWidgetTasks();
    expect(registerWidgetTaskHandler).toHaveBeenCalled();
  });
});

describe('the app’s entry', () => {
  it('registers the widget task before any screen mounts', () => {
    const registerWidgetTasks = jest.fn();
    jest.isolateModules(() => {
      jest.doMock('../platform', () => ({ registerWidgetTasks }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the entry runs on import
      require('../../../../index');
    });
    expect(registerWidgetTasks).toHaveBeenCalled();
  });
});

describe('iOS', () => {
  it('hands the timeline to its one widget', async () => {
    await ios.redrawWidgets(snapshot);
    await ios.redrawWidgets(null);
    expect(createWidget).toHaveBeenCalledTimes(1);
    expect(jest.mocked(createWidget).mock.calls[0]![0]).toBe(IOS_WIDGET);
    expect(mockTimeline.mock.calls[0]![0]).toHaveLength(2);
    expect(mockTimeline.mock.calls[1]![0]).toHaveLength(1);
  });
});
