/** B-01 / B-02: the Today card layout (order, hidden cards, active-session recovery) and per-card sources (SC-3). */
import { todaySummary } from '@fitlog/domain';
import {
  DEFAULT_LAYOUT,
  cardInput,
  moveCard,
  parseLayout,
  toggleCard,
  visibleCards,
  weekLeft,
} from '../today-model';
import { body, goal, session, TODAY } from '../../progress/__tests__/member-fixtures';

describe('Today layout', () => {
  it('follows the PRD order by default: workout, week, nutrition, body, goals', () => {
    expect(DEFAULT_LAYOUT.order).toEqual(['workout', 'week', 'nutrition', 'body', 'goals']);
    expect(visibleCards(DEFAULT_LAYOUT, { resume: false })).toEqual(DEFAULT_LAYOUT.order);
  });

  it('falls back to the default for anything stored that is not a layout', () => {
    for (const raw of [null, 'x', 3, { order: 'workout' }, { order: [], hidden: 'body' }])
      expect(parseLayout(raw)).toEqual(DEFAULT_LAYOUT);
  });

  it('keeps a stored order, drops unknown or repeated cards and appends cards it lacks', () => {
    expect(
      parseLayout({ order: ['week', 'gymX', 'body', 'week'], hidden: ['goals', 'nope'] }),
    ).toEqual({ order: ['week', 'body', 'workout', 'nutrition', 'goals'], hidden: ['goals'] });
  });

  it('hides and shows a card without changing the other cards', () => {
    const hidden = toggleCard(DEFAULT_LAYOUT, 'body');
    expect(visibleCards(hidden, { resume: false })).toEqual([
      'workout',
      'week',
      'nutrition',
      'goals',
    ]);
    expect(toggleCard(hidden, 'body')).toEqual(DEFAULT_LAYOUT);
    expect(DEFAULT_LAYOUT.hidden).toEqual([]);
  });

  it('never hides active-session recovery: a hidden workout card returns first while a workout runs', () => {
    const layout = moveCard(toggleCard(DEFAULT_LAYOUT, 'workout'), 'workout', 2);
    expect(visibleCards(layout, { resume: false })).not.toContain('workout');
    expect(visibleCards(layout, { resume: true })[0]).toBe('workout');
  });

  it('moves a card up or down and stops at the ends', () => {
    expect(moveCard(DEFAULT_LAYOUT, 'goals', -1).order).toEqual([
      'workout',
      'week',
      'nutrition',
      'goals',
      'body',
    ]);
    expect(moveCard(DEFAULT_LAYOUT, 'workout', -1)).toEqual(DEFAULT_LAYOUT);
    expect(moveCard(DEFAULT_LAYOUT, 'goals', 1)).toEqual(DEFAULT_LAYOUT);
  });
});

describe('Today card sources', () => {
  const input = {
    date: TODAY,
    weeklyGoal: 4,
    sessions: [session(TODAY, [[8, 80]])],
    occurrences: [],
    meals: [],
    targets: [],
    body: [body(TODAY, 78)],
    goals: [goal()],
  };

  it('gives each card only the records it is computed from, so a bad record breaks only its own cards', () => {
    expect(cardInput('nutrition', input).body).toEqual([]);
    expect(cardInput('nutrition', input).sessions).toEqual([]);
    expect(cardInput('body', input).sessions).toEqual([]);
    expect(cardInput('goals', input).body).toEqual(input.body);
    expect(cardInput('goals', input).sessions).toEqual(input.sessions);
    expect(cardInput('week', input).body).toEqual([]);
  });

  it('computes a card from its sources exactly as the whole summary does', () => {
    const whole = todaySummary(input);
    expect(todaySummary(cardInput('body', input)).body).toEqual(whole.body);
    expect(todaySummary(cardInput('goals', input)).goals).toEqual(whole.goals);
    expect(todaySummary(cardInput('week', input)).week).toEqual(whole.week);
  });

  it('counts the sessions left to close the week only while a goal is open', () => {
    expect(weekLeft({ completed: 3, goal: 4 })).toBe(1);
    expect(weekLeft({ completed: 4, goal: 4 })).toBe(0);
    expect(weekLeft({ completed: 5, goal: 4 })).toBe(0);
    expect(weekLeft({ completed: 0, goal: null })).toBeNull();
  });
});
