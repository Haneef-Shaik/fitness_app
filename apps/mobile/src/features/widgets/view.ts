import { localDateAt } from '@fitlog/domain';
import {
  formatCount,
  formatDate,
  formatMeasure,
  formatTime,
  t,
  tf,
  weekdayName,
  type Locale,
} from '@/lib/i18n';
import type { ProteinFact, WidgetSnapshot, WorkoutFact } from './snapshot';

// The words a widget draws, shared by Android, iOS and the preview in the app. It is pure, and takes the time it is
// drawn at: a widget redrawn after the member's midnight never shows the day before as if it were today.

/** A lock-screen widget can be read by anyone holding the phone; a home-screen one needs it unlocked. */
export type WidgetSurface = 'home' | 'lock';

export interface WorkoutView {
  readonly state: WorkoutFact['state'];
  readonly label: string;
  readonly title: string;
  readonly detail: string | null;
}

export interface ProteinView {
  readonly label: string;
  readonly amount: string;
  readonly target: string | null;
  readonly note: string | null;
  /** Share of the target, 0 to 1; null when it cannot be said honestly. */
  readonly ratio: number | null;
}

export type WidgetView =
  | { readonly kind: 'setup'; readonly title: string; readonly hint: string }
  | { readonly kind: 'private'; readonly title: string; readonly hint: string }
  | {
      readonly kind: 'stale';
      readonly title: string;
      readonly hint: string;
      readonly updated: string;
    }
  | {
      readonly kind: 'figures';
      readonly date: string;
      readonly asOf: string;
      readonly workout: WorkoutView | null;
      readonly protein: ProteinView | null;
      /** The whole widget in one sentence: the drawing is a picture to a screen reader. */
      readonly spoken: string;
    };

const shortDate = (date: string, locale: Locale) =>
  `${weekdayName(date, 'short', locale)} ${formatDate(date, 'dayMonth', locale)}`;

function workoutView(workout: WorkoutFact, locale: Locale): WorkoutView {
  const { state } = workout;
  if (state === 'none')
    return {
      state,
      label: t('widgetWorkout', locale),
      title: t('widgetNothingPlanned', locale),
      detail: t('widgetTapToStart', locale),
    };
  const label = t(
    state === 'planned' ? 'widgetPlanned' : state === 'active' ? 'widgetActive' : 'widgetDone',
    locale,
  );
  const title = workout.name ?? t('widgetWorkout', locale);
  if (workout.state === 'planned') {
    const { exercises } = workout;
    return {
      state,
      label,
      title,
      detail: exercises === null ? null : formatCount('exerciseCount', exercises, locale),
    };
  }
  const sets = formatCount('setCount', workout.sets, locale);
  return { state, label, title, detail: tf('widgetSetsLogged', { sets }, locale) };
}

function proteinNote({ grams, incomplete }: ProteinFact, locale: Locale): string | null {
  if (grams === null) return t(incomplete ? 'widgetNotStated' : 'widgetNothingLogged', locale);
  return incomplete ? t('widgetAtLeast', locale) : null;
}

function proteinView(protein: ProteinFact, locale: Locale): ProteinView {
  const { grams, target, incomplete } = protein;
  return {
    label: t('widgetProtein', locale),
    // A partial total says so in the figure itself: the small sizes have no room for the note.
    amount: `${incomplete && grams !== null ? '≥' : ''}${formatMeasure(grams, 'g', locale)}`,
    target:
      target === null
        ? null
        : tf('widgetOfTarget', { target: formatMeasure(target, 'g', locale) }, locale),
    note: proteinNote(protein, locale),
    ratio: grams === null || !target || incomplete ? null : Math.min(1, grams / target),
  };
}

const spoken = (parts: readonly (string | null | undefined)[]) => parts.filter(Boolean).join(', ');

export function widgetView(
  snapshot: WidgetSnapshot | null,
  surface: WidgetSurface,
  now: Date,
  /** Used only when there is no snapshot to say the member's language. */
  fallbackLocale: Locale,
): WidgetView {
  const locale = snapshot?.locale ?? fallbackLocale;
  if (!snapshot)
    return { kind: 'setup', title: t('widgetBrand', locale), hint: t('widgetSetup', locale) };
  // Decided before the date: a private lock screen says nothing about when the app was last used.
  if (surface === 'lock' && !snapshot.lockDetails)
    return {
      kind: 'private',
      title: t('widgetPrivateTitle', locale),
      hint: t('widgetPrivateHint', locale),
    };
  const date = shortDate(snapshot.date, locale);
  const time = formatTime(snapshot.asOf, snapshot.timezone, locale);
  if (localDateAt(now, snapshot.timezone) !== snapshot.date)
    return {
      kind: 'stale',
      title: t('widgetStaleTitle', locale),
      hint: t('widgetStaleHint', locale),
      updated: tf('widgetUpdated', { date, time }, locale),
    };
  const asOf = tf('widgetAsOf', { time }, locale);
  const workout = snapshot.workout && workoutView(snapshot.workout, locale);
  const protein = snapshot.protein && proteinView(snapshot.protein, locale);
  return {
    kind: 'figures',
    date,
    asOf,
    workout,
    protein,
    spoken: spoken([
      date,
      asOf,
      workout && spoken([workout.label, workout.title, workout.detail]),
      protein && spoken([protein.label, protein.amount, protein.target, protein.note]),
    ]),
  };
}
