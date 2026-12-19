/** AP-2.relink: the choices, the open move and the week lines, as plain functions (the screens are in relink-screens.test.tsx). */
import { relinkPreview, type Operation } from '@fitlog/domain';
import { relinkChoices, openRelink, weekLines } from '../history/relink-model';
import { occurrence, programme, session, trainMember } from './train-fixtures';

const DAY = '30000000-0000-4000-8000-000000000011';
const plan = programme({
  days: [{ id: DAY, name: 'Push day', notes: '', weekdays: [1], exercises: [] }],
});
const TODAY = '2026-12-05';

describe('relinkChoices', () => {
  const w = session('2026-12-02', [[8, 60]], { name: 'Chest day' });
  const mon = occurrence('2026-11-30', { status: 'missed' });
  const tue = occurrence('2026-12-01', { status: 'missed' });
  const sat = occurrence('2026-11-28', { status: 'missed' });
  const held = occurrence('2026-11-29', { status: 'completed', sessionId: 'someone-else' });
  const after = occurrence('2026-12-03', { status: 'pending' });
  const data = trainMember({
    data: { sessions: [w], programmes: [plan], occurrences: [sat, mon, held, after, tue] },
  }).data;

  it('lists the free days inside the window newest first, and counts the held ones without offering them', () => {
    const { choices, heldCount } = relinkChoices(data, w, TODAY);
    expect(choices.map((c) => c.occurrence.date)).toEqual([
      '2026-12-01',
      '2026-11-30',
      '2026-11-28',
    ]);
    expect(heldCount).toBe(1);
  });
  it('previews each choice against the same workout', () => {
    const { choices } = relinkChoices(data, w, TODAY);
    expect(choices[0]?.preview).toEqual(relinkPreview(data.occurrences, w.id, tue.id, TODAY));
  });
});

describe('openRelink', () => {
  const op = (
    id: string,
    status: Operation['status'],
    kind: Operation['kind'] = 'session.relink',
    entityId = 'w1',
  ) =>
    ({
      id,
      ownerId: 'o',
      entityId,
      kind,
      baseRevision: 1,
      payload: {},
      createdAt: 'x',
      dependencies: [],
      attempts: 0,
      status,
      error: null,
    }) as Operation;

  it('is the newest move of this workout that has not finished, and nothing once it synced', () => {
    expect(openRelink([op('a', 'synced')], 'w1')).toBeNull();
    expect(openRelink([op('a', 'pending'), op('b', 'synced')], 'w1')?.id).toBe('a');
    expect(openRelink([op('a', 'conflict'), op('b', 'pending')], 'w1')?.id).toBe('b');
    expect(openRelink([op('a', 'pending', 'session.update')], 'w1')).toBeNull();
    expect(openRelink([op('a', 'pending', 'session.relink', 'w2')], 'w1')).toBeNull();
  });
});

describe('weekLines', () => {
  it('is one line when the move stays inside a week, and two when it crosses weeks', () => {
    const w = session('2026-12-02', [[8, 60]], { name: 'Chest day' });
    const mon = occurrence('2026-11-30', { status: 'missed' });
    const tue = occurrence('2026-12-01', { status: 'completed', sessionId: w.id });
    const sat = occurrence('2026-11-28', { status: 'missed' });
    const occurrences = [mon, tue, sat];
    expect(weekLines(relinkPreview(occurrences, w.id, mon.id, TODAY))).toHaveLength(1);
    expect(weekLines(relinkPreview(occurrences, w.id, sat.id, TODAY))).toHaveLength(2);
  });
});
