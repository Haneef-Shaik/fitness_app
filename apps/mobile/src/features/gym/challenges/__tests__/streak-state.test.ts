import { freezeSaves, notStarted } from '../streak-state';

const weeks = (...statuses: ('met' | 'frozen' | 'missed')[]) =>
  statuses.map((status) => ({ status }));

describe('a streak that has not started', () => {
  test('no closed week counted', () => {
    expect(notStarted(0, weeks('missed', 'missed'))).toBe(true);
    expect(notStarted(0, [])).toBe(true);
  });
  test('an earlier week that counted, or a run, is something to look back on', () => {
    expect(notStarted(0, weeks('missed', 'met'))).toBe(false);
    expect(notStarted(2, weeks('met', 'met'))).toBe(false);
  });
});

describe('a freeze is worth spending only when it brings a streak back', () => {
  test.each([
    [weeks('missed', 'met', 'missed'), true],
    [weeks('missed', 'frozen', 'met'), true],
    [weeks('missed', 'missed', 'met'), false],
    [weeks('missed', 'frozen', 'missed'), false],
    [weeks('missed'), false],
  ])('%j: %s', (recent, saves) => {
    expect(freezeSaves(recent)).toBe(saves);
  });
});
