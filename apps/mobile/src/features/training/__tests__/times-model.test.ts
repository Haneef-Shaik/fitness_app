/** F-04 Change times: what a member types becomes the two instants, and a refusal says what is wrong. */
import { parseClock, readTimes, timesOf, timesProblem } from '../history/times-model';
import { session } from './train-fixtures';

const workout = {
  ...session('2026-12-01', [[8, 60]]),
  startedAt: '2026-12-01T04:00:40.000Z',
  endedAt: '2026-12-01T05:00:20.000Z',
};
const NOW = '2026-12-05T06:00:00Z';
const read = (over: Partial<ReturnType<typeof timesOf>>, of = workout) =>
  readTimes({ ...timesOf(of), ...over }, of);

describe('parseClock', () => {
  it.each([
    ['18:30', 18, 30],
    ['6:30 pm', 18, 30],
    ['6.30PM', 18, 30],
    ['12:05 am', 0, 5],
    ['12:05 pm', 12, 5],
    [' 09:00 ', 9, 0],
  ])('reads %s', (text, hour, minute) => expect(parseClock(text)).toEqual({ hour, minute }));
  it.each(['', '9', '24:00', '9:60', '13:00 pm', '0:30 am', 'nine'])('refuses "%s"', (text) =>
    expect(parseClock(text)).toBeNull(),
  );
});

describe('readTimes', () => {
  it('keeps the stored seconds of a time that was not changed', () => {
    expect(read({})).toEqual({ startedAt: workout.startedAt, endedAt: workout.endedAt });
  });
  it('puts an end before the start on the next day', () => {
    expect(read({ start: '23:30', end: '00:15' })).toEqual({
      startedAt: '2026-12-01T18:00:00.000Z',
      endedAt: '2026-12-01T18:45:00.000Z',
    });
  });
  it('does not stretch a workout shorter than a minute to a whole day', () => {
    const short = { ...workout, endedAt: '2026-12-01T04:00:55.000Z' };
    expect(read({}, short)).toEqual({ startedAt: short.startedAt, endedAt: short.endedAt });
  });
  it('reads nothing from a time that is not one', () => {
    expect(read({ end: 'later' })).toBeNull();
  });
});

describe('timesProblem', () => {
  const occurrence = {
    id: 'o',
    programmeId: 'p',
    dayId: 'd',
    date: '2026-12-01',
    timezone: 'Asia/Kolkata',
    status: 'completed' as const,
    sessionId: workout.id,
    revision: 1,
  };
  it('accepts the times as they were', () => {
    expect(timesProblem(workout, read({})!, NOW, occurrence)).toBeNull();
  });
  it('says when the workout would end in the future', () => {
    expect(timesProblem(workout, read({ date: '2026-12-05', end: '23:00' })!, NOW, null)).toMatch(
      /still in the future/,
    );
  });
  it('names the pause the new times would cut off', () => {
    const paused = {
      ...workout,
      pauses: [{ startedAt: '2026-12-01T04:20:00Z', endedAt: '2026-12-01T04:30:00Z' }],
    };
    expect(timesProblem(paused, read({ end: '09:55' }, paused)!, NOW, null)).toMatch(/You paused/);
  });
  it('names the planned day the workout counts for', () => {
    expect(timesProblem(workout, read({ date: '2026-11-30' })!, NOW, occurrence)).toMatch(
      /counts for 1 Dec 2026/,
    );
  });
});
