import { performedSetSchema, sessionInstanceSchema, sessionSchema } from '@fitlog/domain';
import type { WorkoutSession } from '@fitlog/domain';
import { REALISTIC_HISTORY, seedMemberData } from '../commit-benchmark-seed';
import { parseSession } from '../session-parse';

/**
 * A commit used to run the whole session through zod again (29 ms on the reference phone, MB-3.fast). The session's
 * exercises and earlier sets are immutable values that were checked when they were made, so each is checked once and then
 * recognised by identity. Everything not yet checked is checked exactly as before.
 */
const owner = '00000000-0000-4000-8000-0000000000b3';
const sessions = () =>
  seedMemberData(owner, {
    ...REALISTIC_HISTORY,
    completedSessions: 3,
    exercises: 30,
    foods: 5,
    meals: 3,
  }).sessions;
const first = (): WorkoutSession => sessions()[0] as WorkoutSession;
const withCalls = <T>(run: () => T) => {
  const instances = jest.spyOn(sessionInstanceSchema, 'parse');
  const sets = jest.spyOn(performedSetSchema, 'parse');
  try {
    const out = run();
    return { out, instances: instances.mock.calls.length, sets: sets.mock.calls.length };
  } finally {
    instances.mockRestore();
    sets.mockRestore();
  }
};

describe('parseSession', () => {
  it('returns what the full schema returns for a valid session', () => {
    for (const session of sessions())
      expect(parseSession(session)).toEqual(sessionSchema.parse(session));
  });

  it('checks every exercise and set the first time it sees them', () => {
    const session = first();
    const seen = withCalls(() => parseSession(session));
    expect(seen.instances).toBe(session.instances.length);
    expect(seen.sets).toBe(session.sets.length);
  });

  it('checks only the new set when a commit adds one to a session it already checked', () => {
    const checked = parseSession(first());
    const added = performedSetSchema.parse({
      ...checked.sets[0],
      id: 'a'.repeat(8) + '-0000-4000-8000-000000000001',
    });
    const next = { ...checked, sets: [...checked.sets, added], revision: checked.revision + 1 };
    const seen = withCalls(() => parseSession(next));
    expect(seen.instances).toBe(0);
    expect(seen.sets).toBe(1);
    expect(seen.out.sets).toHaveLength(checked.sets.length + 1);
  });

  it('keeps the very objects it recognised, so their stored text is reused', () => {
    const checked = parseSession(first());
    const next = parseSession({ ...checked, notes: 'changed' });
    expect(next.instances[0]).toBe(checked.instances[0]);
    expect(next.sets[0]).toBe(checked.sets[0]);
    expect(next.notes).toBe('changed');
  });

  it('still checks the session itself on every call', () => {
    const checked = parseSession(first());
    expect(() => parseSession({ ...checked, status: 'finished' as never })).toThrow();
    expect(() => parseSession({ ...checked, revision: 0 })).toThrow();
  });

  it('rejects a bad set, even beside sets it already knows', () => {
    const checked = parseSession(first());
    const bad = { ...checked.sets[0], reps: 0 } as never;
    expect(() => parseSession({ ...checked, sets: [...checked.sets, bad] })).toThrow();
  });

  it('rejects a bad exercise instance that arrives from storage, which is not yet known', () => {
    const stored = JSON.parse(JSON.stringify(first())) as WorkoutSession;
    (stored.instances[0] as { skipped: unknown }).skipped = 'yes';
    expect(() => parseSession(stored)).toThrow();
  });

  it('does not recognise a copy of a checked set by its content: a changed copy is checked again', () => {
    const checked = parseSession(first());
    const edited = { ...checked.sets[0], rpe: 11 } as never;
    expect(() => parseSession({ ...checked, sets: [edited, ...checked.sets.slice(1)] })).toThrow();
  });

  describe('the time zone check', () => {
    // The schema builds an Intl.DateTimeFormat to test a zone name: about 25 ms on the reference phone, on every parse.
    it('builds a zone checker once per zone name, however many sessions are parsed', () => {
      const real = Intl.DateTimeFormat;
      const built: string[] = [];
      const spy = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((
        locale?: string | string[],
        options?: Intl.DateTimeFormatOptions,
      ) => {
        built.push(options?.timeZone ?? '');
        return new real(locale, options);
      }) as never);
      try {
        const session = { ...first(), timezone: 'Asia/Tokyo' };
        parseSession(session);
        parseSession({ ...session, notes: 'again' });
        parseSession({ ...session, notes: 'and again' });
        expect(built.filter((zone) => zone === 'Asia/Tokyo')).toHaveLength(1);
      } finally {
        spy.mockRestore();
      }
    });

    it('still refuses a zone that does not exist, every time it is offered', () => {
      const bad = { ...first(), timezone: 'Mars/Olympus' };
      expect(() => parseSession(bad)).toThrow();
      expect(() => parseSession(bad)).toThrow();
    });

    it('refuses a zone that is not text', () => {
      expect(() => parseSession({ ...first(), timezone: 5 as never })).toThrow();
    });
  });

  it('gives the same stored text as the full schema, key for key', () => {
    for (const session of sessions())
      expect(JSON.stringify(parseSession(session))).toBe(
        JSON.stringify(sessionSchema.parse(session)),
      );
  });

  it('reports a damaged stored session as the full schema does', () => {
    const damaged = { ...first(), instances: undefined } as unknown as WorkoutSession;
    expect(() => parseSession(damaged)).toThrow(/instances/);
    const badSet = { ...first(), sets: [{ ...first().sets[0], reps: 0 }] } as WorkoutSession;
    expect(() => parseSession(badSet)).toThrow(/sets/);
  });

  it('checks a second zone after the first, and an empty session is returned whole', () => {
    expect(parseSession({ ...first(), timezone: 'Asia/Tokyo' }).timezone).toBe('Asia/Tokyo');
    expect(parseSession({ ...first(), timezone: 'America/New_York' }).timezone).toBe(
      'America/New_York',
    );
    const empty = { ...first(), instances: [], sets: [] };
    expect(parseSession(empty)).toEqual(sessionSchema.parse(empty));
  });
});
