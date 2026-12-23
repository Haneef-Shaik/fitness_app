// Where a tap on a widget goes. Only tab routes: a widget is a picture that can be hours old, so it never names a
// record (a session, a meal) that may be gone by the time it is tapped.
export const WIDGET_LINKS = Object.freeze({
  today: 'fitlog://today',
  train: 'fitlog://train',
  food: 'fitlog://food',
});

export const HOME_WIDGET = 'FitLogToday';
export const LOCK_WIDGET = 'FitLogLock';
export const WIDGET_NAMES = [HOME_WIDGET, LOCK_WIDGET] as const;
/** The one iOS widget: its lock-screen family follows the member's choice (app.config.ts names it too). */
export const IOS_WIDGET = 'FitLogWidget';
