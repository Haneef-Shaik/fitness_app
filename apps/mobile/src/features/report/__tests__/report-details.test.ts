import {
  FREQUENCIES,
  KINDS,
  MAX_COMMENT,
  MAX_EXPECTED,
  MAX_WORDS,
  NO_ANSWERS,
  nextTrail,
  reportComment,
} from '../report-details';

describe('reportComment', () => {
  it('is only the tester’s words when nothing else is known', () => {
    expect(reportComment({ ...NO_ANSWERS, words: '  It froze ' }, [])).toBe('It froze');
  });

  it('puts every answer on a labelled line of its own under the words', () => {
    expect(
      reportComment(
        {
          words: 'I added oats twice.\nThe total did not change.',
          expected: ' 300 kcal\nmore ',
          kind: 'wrong',
          often: 'always',
        },
        ['/today', '/food'],
      ),
    ).toBe(
      [
        'I added oats twice.',
        'The total did not change.',
        '',
        'Expected: 300 kcal more',
        'Kind: Wrong information',
        'How often: Every time',
        'Screens before: /today > /food',
      ].join('\n'),
    );
  });

  it('leaves out what was not answered', () => {
    expect(reportComment({ ...NO_ANSWERS, words: 'Slow', often: 'once' }, [])).toBe(
      'Slow\n\nHow often: Just once',
    );
  });

  it('fits the longest answers whole, so the receiver never cuts one off', () => {
    const trail = Array.from(
      { length: 5 },
      (_, i) => `/gym/[gymId]/member/${'long'.repeat(20)}${i}`,
    );
    for (const kind of KINDS)
      for (const often of FREQUENCIES) {
        const comment = reportComment(
          { words: 'w'.repeat(MAX_WORDS), expected: 'e'.repeat(MAX_EXPECTED), kind, often },
          trail,
        );
        expect(comment.length).toBeLessThanOrEqual(MAX_COMMENT);
        expect(comment).toContain('w'.repeat(MAX_WORDS));
        expect(comment).toContain('e'.repeat(MAX_EXPECTED));
        // Whole screens only: the oldest go first when they do not all fit.
        expect(comment).toMatch(/Screens before: \/gym\/.*long4$/);
      }
  });

  it('cuts words that are too long before it cuts an answer', () => {
    const comment = reportComment(
      { ...NO_ANSWERS, words: 'w'.repeat(MAX_COMMENT * 2), often: 'sometimes' },
      [],
    );
    expect(comment).toHaveLength(MAX_COMMENT);
    expect(comment).toMatch(/How often: Sometimes$/);
  });
});

describe('nextTrail', () => {
  it('keeps the last screens in order, without repeating the one that is open', () => {
    const visits = ['/', '/today', '/today', '/food', '/today', '/gym', '/gym/[gymId]', '/plan'];
    const trail = visits.reduce(nextTrail, [] as readonly string[]);
    expect(trail).toEqual(['/today', '/food', '/today', '/gym', '/gym/[gymId]', '/plan']);
  });
});
