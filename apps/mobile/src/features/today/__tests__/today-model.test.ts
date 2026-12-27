/** B-01 / B-02: the Today card layout (order, hidden cards, active-session recovery) and per-card sources (SC-3). */
import { todaySummary } from '@fitlog/domain';
import {
  DEFAULT_LAYOUT,
  cardInput,
  moveCard,
  parseLayout,
  toggleCard,
  visibleCards,
} from '../today-model';
import { body, goal, session, TODAY } from '../../progress/__tests__/member-fixtures';

describe('Today layout', () => {
  it('follows the PRD order by default: the week with its workout, nutrition, body, goals', () => {
    expect(DEFAULT_LAYOUT.order).toEqual(['workout', 'nutrition', 'body', 'goals']);
    expect(visibleCards(DEFAULT_LAYOUT, { resume: false })).toEqual(DEFAULT_LAYOUT.order);
  });

  it('falls back to the default for anything stored that is not a layout', () => {
    for (const raw of [null, 'x', 3, { order: 'workout' }, { order: [], hidden: 'body' }])
      expect(parseLayout(raw)).toEqual(DEFAULT_LAYOUT);
  });

  it('keeps a stored order, drops unknown or repeated cards and appends cards it lacks', () => {
    expect(
      parseLayout({ order: ['goals', 'gymX', 'body', 'goals'], hidden: ['goals', 'nope'] }),
    ).toEqual({ order: ['goals', 'body', 'workout', 'nutrition'], hidden: ['goals'] });
  });

  it('reads a layout saved while the week was a card of its own: it is part of the workout now', () => {
    expect(
      parseLayout({ order: ['workout', 'week', 'body', 'nutrition', 'goals'], hidden: ['week'] }),
    ).toEqual({ order: ['workout', 'body', 'nutrition', 'goals'], hidden: [] });
  });

  it('keeps the week in sight for a member who had hidden only the workout', () => {
    const order = ['workout', 'week', 'nutrition', 'body', 'goals'];
    expect(parseLayout({ order, hidden: ['workout', 'body'] }).hidden).toEqual(['body']);
    expect(parseLayout({ order, hidden: ['workout', 'week'] }).hidden).toEqual(['workout']);
    // Saved since then: hiding the card is the member's own choice.
    expect(parseLayout({ order: ['workout', 'body'], hidden: ['workout'] }).hidden).toEqual([
      'workout',
    ]);
  });

  it('hides and shows a card without changing the other cards', () => {
    const hidden = toggleCard(DEFAULT_LAYOUT, 'body');
    expect(visibleCards(hidden, { resume: false })).toEqual(['workout', 'nutrition', 'goals']);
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
    expect(cardInput('workout', input).body).toEqual([]);
  });

  it('computes a card from its sources exactly as the whole summary does', () => {
    const whole = todaySummary(input);
    expect(todaySummary(cardInput('body', input)).body).toEqual(whole.body);
    expect(todaySummary(cardInput('goals', input)).goals).toEqual(whole.goals);
    expect(todaySummary(cardInput('workout', input)).week).toEqual(whole.week);
  });
});
