# AP-8 mutation checks

Each guard was broken in the source, the named tests run with Jest, and the file restored. Run on 24 December 2026 on the Mac,
at commit `f98ae3ec` (the later panel-width fix `c3ba4dce` added its own red run: three `gives each panel its own share` tests
failed with `Received: NaN` before the fix).

| Guard | Break | Result | Tests that failed (first two) |
|---|---|---|---|
| A day-old figure is never drawn as today | `widgets/view.ts`: `if (localDateAt(now, snapshot.timezone) !== snapshot.date)` to `if (false)` | caught | widgetView › stale figures › drops every figure once the member’s date has moved on, and says when it was last updated; widgetView › stale figures › turns stale at the member’s midnight, not the UTC one |
| A lock-screen widget hides figures until chosen | `widgets/view.ts`: `surface === 'lock' && !snapshot.lockDetails` to `surface === 'lock' && false` | caught | widgetView › lock screen privacy › by default shows no workout, figure or time on the lock screen; widgetView › lock screen privacy › stays private when stale, so not even the date of the last use shows |
| The lock-screen choice starts off | `widgets/use-widget-lock.ts`: `(raw) => raw === true, false)` to `(raw) => raw !== false, true)` | caught | WidgetSettingsScreen › previews the widget with the member’s own figures and their time; WidgetSettingsScreen › starts with details off the lock screen, and shows what that looks like |
| The lock-screen choice is per account | `widgets/use-widget-lock.ts`: ``fitlog.widgetLockDetails.v1.${userId}`` to `'fitlog.widgetLockDetails.v1.'` | caught | WidgetSettingsScreen › reads back one member’s choice, and never shows it for another |
| Only the open account writes the widget | `widgets/publisher.ts`: `snapshot.userId === account && write(snapshot)` to `write(snapshot)` | caught | createWidgetPublisher › publishes nothing for an account that is not open; createWidgetPublisher › refuses a late publish from the account that was cleared |
| A clear closes the account | `widgets/publisher.ts`: `    account = null;\n    return enqueue` to `    return enqueue` | caught | createWidgetPublisher › refuses a late publish from the account that was cleared; createWidgetPublisher › drops a queued publish when the account is cleared before it runs |
| Sign-out clears even before an account opened | `widgets/publisher.ts`: `userId === null \|\| ` to `(removed)` | caught | createWidgetPublisher › sessionChanged › clears on sign-out when no account was opened yet |
| A refused write removes the older copy | `widgets/publisher.ts`: `const removed = await save(null);` to `const removed = false;` | caught | createWidgetPublisher › drops the saved copy when the new one cannot be saved; createWidgetPublisher › counts a clear as made when the second try removes the copy |
| A clear that failed is reported | `widgets/publisher.ts`: `if (!(await write(null))) throw` to `if (!(await write(null)) && false) throw` | caught | createWidgetPublisher › still draws the neutral state when the store cannot be written; createWidgetPublisher › reports a clear it could not make, so an account deletion does not claim a clean phone |
| A copy that cannot be deleted is overwritten | `widgets/store.ts`: `await deviceStore.setItem(SNAPSHOT_KEY, '');` to `(removed)` | caught | the saved widget snapshot › is overwritten with nothing when it cannot be deleted |
| The signed-out screens clear the widget | `src/features/auth/AuthFlow.tsx`: `widgetPublisher.clear().catch(() => undefined);` to `(removed)` | caught | WidgetAccountWatch › the signed-out screens clear the widgets too, for a session lost with nobody watching |
| Account deletion clears the widget | `src/features/settings/account-device.ts`: `clearWidgets: () => widgetPublisher.clear(),` to `clearWidgets: async () => {},` | caught | the default dependencies › clear the real widgets and report when that fails |
| The initial auth event never clears | `widgets/WidgetAccountWatch.tsx`: `if (event !== 'INITIAL_SESSION')` to `if (true)` | caught | WidgetAccountWatch › ignores the initial event: an offline start has no session and is not a sign-out |
| Unknown protein is never zero (widgets) | `widgets/view.ts`: `formatMeasure(grams, 'g', locale)}` to `formatMeasure(grams ?? 0, 'g', locale)}` | caught | widgetView › never draws unknown protein as zero; widgetView › says a partly stated total is a lower bound and draws no ring share for it |
| Unknown protein is never zero (preview) | `widgets/WidgetPreview.tsx`: `protein.grams !== null && view.protein.ratio !== null ?` to `true ?` | caught | WidgetSettingsScreen › shows no zero, on screen or to a screen reader, for a member with nothing logged |
| A partial total reads as a floor | `widgets/view.ts`: `incomplete && grams !== null ? '≥' : ''` to `''` | caught | widgetView › says a partly stated total is a lower bound and draws no ring share for it; a partial protein total › reads as a floor in the amount itself, and an exact one does not |
| Records must be read before publishing | `widgets/WidgetUpkeep.tsx`: `if (!ready) return;` to `(removed)` | caught | WidgetUpkeep › publishes nothing until the records on the phone have been read |
| Leaving the app restamps the time | `widgets/WidgetUpkeep.tsx`: `publish.current(true)` to `publish.current(false)` | caught | WidgetUpkeep › restamps the time when the member leaves and when they return |
| A committed record redraws | `widgets/WidgetUpkeep.tsx`: `[publisher, data, ready, date,` to `[publisher, ready, date,` | caught | WidgetUpkeep › publishes a committed meal at once; WidgetUpkeep › publishes a committed set at once |
| A new day redraws with the app open | `widgets/WidgetUpkeep.tsx`: `[publisher, data, ready, date,` to `[publisher, data, ready,` | caught | WidgetUpkeep › publishes the new day at midnight with the app open |
| A failed write is tried again | `widgets/WidgetUpkeep.tsx`: `sent.current = null;\n      });` to `sent.current = snapshot;\n      });` | caught | WidgetUpkeep › tries the same figures again after a write that failed |
| Unchanged figures are not redrawn | `widgets/snapshot.ts`: `JSON.stringify({ ...a, asOf: null }) === JSON.stringify({ ...b, asOf: null })` to `JSON.stringify(a) === JSON.stringify(b)` | caught | sameFigures › ignores only the time; WidgetUpkeep › does not redraw for a change that shows nothing different |
| An untrusted stored copy is dropped | `widgets/snapshot.ts`: `return parsed.success ? parsed.data : null;` to `return parsed.success ? parsed.data : (JSON.parse(raw) as WidgetSnapshot);` | caught | parseSnapshot › refuses another version; parseSnapshot › refuses a missing date |
| The headless redraw draws the widget asked for | `widgets/task-handler.ts`: `props.widgetInfo.widgetName,` to `'FitLogToday',` | caught | widgetTaskHandler (drawn with the app closed) › draws the lock widget private by default, with the app closed too |
| A publish redraws both widgets | `widgets/platform.android.ts`: `WIDGET_NAMES.map(` to `WIDGET_NAMES.slice(0, 1).map(` | caught | Android › redraws both widgets, each with its own layout; Android › draws both neutral when there is nothing to show |
| The entry registers the widget task | `index.js`: `\nregisterWidgetTasks();` to `(removed)` | caught | the app’s entry › registers the widget task before any screen mounts |
| The app mounts the upkeep | `src/app/_layout.tsx`: `<WidgetUpkeep />` to `(removed)` | caught | root layout specimen gate › renders the app, not the type specimen, in a normal build |
| The app mounts the account watch | `src/app/_layout.tsx`: `<WidgetAccountWatch />` to `(removed)` | caught | root layout specimen gate › renders the app, not the type specimen, in a normal build |
| The workout panel opens Train | `widgets/android/HomeWidget.tsx`: `{...open(WIDGET_LINKS.train)}` to `{...open(WIDGET_LINKS.today)}` | caught | home widget › opens Train from the workout, Food from protein and Today from the rest |
| The ring fits its panel | `widgets/android/HomeWidget.tsx`: `Math.min(RING, width, height)` to `RING` | caught | home widget › keeps the ring inside its panel at 200 x 150; home widget › keeps the ring inside its panel at 260 x 150 |
| The home widget stays off the lock screen | `app.config.ts`: `'home_screen\|not_keyguard'` to `'home_screen'` | caught | app.config native identity and splash › declares the Android widgets: the home one stays off the lock screen, the lock one is the member’s choice (AP-8) |
| iOS marks figures for redaction | `widgets/ios/timeline.ts`: `redact: !snapshot?.lockDetails,` to `redact: false,` | caught | the iOS layout › marks every figure on systemSmall for redaction on a locked phone until the member chooses to show them; the iOS layout › marks every figure on systemMedium for redaction on a locked phone until the member chooses to show them |
| iOS drops the figures at midnight | `widgets/ios/timeline.ts`: `if (midnight.getTime() <= now.getTime()) return [current];` to `return [current];` | caught | iOS › hands the timeline to its one widget; iosTimeline › drops the figures at the member’s midnight without the app running |

33 of 33 breaks were caught.

"The signed-out screens clear the widget" was caught by `account-watch.test.tsx`; the first run of that break only ran the auth
folder, which has no test for it, so it was rerun against the widget tests.

## Attempt 2: iOS type sizes (`ios.test.ts`, against `47d32be1` and its parent)

| Break | Failing test |
|-------|--------------|
| notice title written as `size: 17` | `sets a notice in the sizes it was given` |
| date stamp written as `size: 10` | `sets every line on systemSmall…`, `…systemMedium…`, `sets the lock screen’s lines…` |
| lock protein figure written as `15` | `sets the lock screen’s lines in the sizes it was given` |
| protein note written as `size: 10` | `sets every line on systemSmall…`, `…systemMedium…` |
| timeline `title` written as `17` | `takes every type size from the theme’s scale` (since replaced by the row-six test) |
| timeline `body` written as `12`, today's token value | `takes each type size from its own role in the theme’s scale` |
| timeline `body` taken from `labelMedium`, also 12 | the same |
| a line drawn with `font({})`, no size | `sets every line on systemSmall…`, `…systemMedium…`, `sets the lock screen’s lines…` |
