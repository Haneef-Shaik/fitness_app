import type { TodayInput } from '@fitlog/domain';

// Today's layout (PRD 11.3, B-02). The default order is the PRD's: active or scheduled workout, nutrition, latest body
// trend, active goals, weekly consistency. The gym card is MVP-G and is not part of this layout yet. The member can hide
// and reorder every card; active-session recovery is never hidden.

export const TODAY_CARDS = ['workout', 'nutrition', 'body', 'goals', 'week'] as const;
export type TodayCard = (typeof TODAY_CARDS)[number];
export interface TodayLayout {
  readonly order: readonly TodayCard[];
  readonly hidden: readonly TodayCard[];
}

export const DEFAULT_LAYOUT: TodayLayout = Object.freeze({
  order: Object.freeze([...TODAY_CARDS]),
  hidden: Object.freeze([]),
});

const isCard = (value: unknown): value is TodayCard =>
  typeof value === 'string' && (TODAY_CARDS as readonly string[]).includes(value);

/** A stored layout, repaired: unknown and repeated cards dropped, missing cards appended; anything else is the default. */
export function parseLayout(raw: unknown): TodayLayout {
  if (!raw || typeof raw !== 'object') return DEFAULT_LAYOUT;
  const { order, hidden } = raw as { order?: unknown; hidden?: unknown };
  if (!Array.isArray(order) || !Array.isArray(hidden)) return DEFAULT_LAYOUT;
  const kept = [...new Set(order.filter(isCard))];
  return {
    order: [...kept, ...TODAY_CARDS.filter((card) => !kept.includes(card))],
    hidden: [...new Set(hidden.filter(isCard))],
  };
}

export function toggleCard(layout: TodayLayout, card: TodayCard): TodayLayout {
  return {
    order: layout.order,
    hidden: layout.hidden.includes(card)
      ? layout.hidden.filter((c) => c !== card)
      : [...layout.hidden, card],
  };
}

/** Moves a card `delta` places; a move past either end leaves the layout as it is. */
export function moveCard(layout: TodayLayout, card: TodayCard, delta: number): TodayLayout {
  const from = layout.order.indexOf(card);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= layout.order.length) return layout;
  const order = layout.order.filter((c) => c !== card);
  return { order: [...order.slice(0, to), card, ...order.slice(to)], hidden: layout.hidden };
}

/** The cards to draw, in order. While a workout runs its card shows first even if hidden (recovery, PRD 11.3). */
export function visibleCards(layout: TodayLayout, { resume }: { resume: boolean }): TodayCard[] {
  const shown = layout.order.filter((card) => !layout.hidden.includes(card));
  return resume ? ['workout', ...shown.filter((c) => c !== 'workout')] : shown;
}

const none = { sessions: [], occurrences: [], meals: [], targets: [], body: [], goals: [] };

/**
 * The records each card is computed from. Each card runs `todaySummary` on its own sources, so a record that cannot be
 * read breaks only the cards that use it (PRD 11.3: a widget failure must not hide other cards).
 */
export function cardInput(card: TodayCard, input: TodayInput): TodayInput {
  const base = { ...none, date: input.date, weeklyGoal: input.weeklyGoal };
  switch (card) {
    case 'workout':
      return { ...base, sessions: input.sessions, occurrences: input.occurrences };
    case 'nutrition':
      return { ...base, meals: input.meals, targets: input.targets };
    case 'body':
      return { ...base, body: input.body };
    case 'goals':
      return { ...base, body: input.body, sessions: input.sessions, goals: input.goals };
    case 'week':
      return { ...base, sessions: input.sessions };
  }
}

/** Sessions still to do to close the week; null without a weekly goal. */
export function weekLeft({ completed, goal }: { completed: number; goal: number | null }) {
  return goal === null ? null : Math.max(0, goal - completed);
}
