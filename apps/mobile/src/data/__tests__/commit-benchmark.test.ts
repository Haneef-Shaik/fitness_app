import {
  exerciseSchema,
  foodSchema,
  goalSchema,
  mealItemSchema,
  programmeSchema,
  sessionSchema,
  bodyEntrySchema,
} from '@fitlog/domain';
import {
  DEFAULT_CONFIG,
  percentile,
  runCommitBenchmark,
  summarize,
  type BenchmarkConfig,
} from '../commit-benchmark';
import { REPORT_TAG, reportLines } from '../commit-benchmark-report';
import { REALISTIC_HISTORY, seedMemberData } from '../commit-benchmark-seed';
import { counter, diskCache, type Disk } from './outbox-world';

const owner = '00000000-0000-4000-8000-0000000000b3';
const small: BenchmarkConfig = {
  sessions: 3,
  commitsPerSession: 4,
  pauseMs: 0,
  history: { ...REALISTIC_HISTORY, completedSessions: 5, foods: 10, meals: 9, exercises: 30 },
};
const harness = (config: BenchmarkConfig = small) => {
  const disk: Disk = { saved: null, writes: 0 };
  let t = 0;
  return {
    disk,
    run: () =>
      runCommitBenchmark({
        ownerId: owner,
        cache: diskCache(disk),
        uuid: counter(),
        clock: () => (t += 3),
        wait: async () => {},
        config,
      }),
  };
};

describe('percentiles use the nearest rank', () => {
  test('p95 of 1..100 is 95 and of 1..20 is 19', () => {
    expect(
      percentile(
        Array.from({ length: 100 }, (_, i) => i + 1),
        95,
      ),
    ).toBe(95);
    expect(
      percentile(
        Array.from({ length: 20 }, (_, i) => i + 1),
        95,
      ),
    ).toBe(19);
  });
  test('order does not matter and one sample is every percentile', () => {
    expect(percentile([9, 1, 5], 50)).toBe(5);
    expect(percentile([7], 99)).toBe(7);
  });
  test('p100 is the maximum and an empty set is refused', () => {
    expect(percentile([3, 8, 1], 100)).toBe(8);
    expect(() => percentile([], 95)).toThrow('No samples');
  });
  test('a slow tail is seen by p99 but not by p50', () => {
    const ms = [...Array.from({ length: 98 }, () => 10), 500, 600];
    const s = summarize(ms.map((m, i) => ({ session: 1 + (i % 20), index: i, ms: m })));
    expect([s.p50, s.p95, s.p99, s.max, s.count, s.sessions]).toEqual([10, 10, 500, 600, 100, 20]);
  });
});

describe('the seeded history is a valid, heavy member', () => {
  const data = seedMemberData(owner);
  test('every record passes the domain schemas', () => {
    data.exercises.forEach((e) => exerciseSchema.parse(e));
    data.foods.forEach((f) => foodSchema.parse(f));
    data.programmes.forEach((p) => programmeSchema.parse(p));
    data.sessions.forEach((s) => sessionSchema.parse(s));
    data.meals.forEach((m) => mealItemSchema.parse(m));
    data.body.forEach((b) => bodyEntrySchema.parse(b));
    data.goals.forEach((g) => goalSchema.parse(g));
  });
  test('it has the size the goal names and no workout in progress', () => {
    expect(data.exercises).toHaveLength(238);
    expect(data.foods).toHaveLength(500);
    expect(data.sessions.length).toBeGreaterThanOrEqual(100);
    expect(data.sessions.every((s) => s.status === 'completed')).toBe(true);
  });
  test('ids are unique and the same seed gives the same member', () => {
    const ids = [...data.exercises, ...data.foods, ...data.sessions, ...data.meals].map(
      (x) => x.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(seedMemberData(owner)).toEqual(data);
  });
});

describe('the benchmark measures real durable commits', () => {
  test('every sample is a commit that is on disk afterwards', async () => {
    const { run, disk } = harness();
    const result = await run();
    expect(result.samples).toHaveLength(12);
    expect(result.durableCommits).toBe(12);
    expect(disk.saved?.operations.filter((o) => o.kind === 'set.commit')).toHaveLength(12);
    expect(result.samples.map((s) => s.ms)).toEqual(Array(12).fill(3));
    expect(new Set(result.samples.map((s) => s.session))).toEqual(new Set([1, 2, 3]));
  });
  test('the cache holds the history and grows as the outbox fills', async () => {
    const result = await harness().run();
    expect(result.cacheBytes.start).toBeGreaterThan(100_000);
    expect(result.cacheBytes.end).toBeGreaterThan(result.cacheBytes.start);
  });
  test('a commit the store ignores is an error, not a fast sample', async () => {
    const disk: Disk = { saved: null, writes: 0 };
    // One fixed id makes every set command a replay of the workout's own start, which the store acknowledges and drops.
    await expect(
      runCommitBenchmark({
        ownerId: owner,
        cache: diskCache(disk),
        uuid: () => '00000000-0000-4000-8000-000000000999',
        clock: () => 0,
        wait: async () => {},
        config: small,
      }),
    ).rejects.toThrow('A commit was not queued');
  });
  test('nothing to measure is refused', async () => {
    const { disk } = harness();
    await expect(
      runCommitBenchmark({
        ownerId: owner,
        cache: diskCache(disk),
        uuid: counter(),
        clock: () => 0,
        wait: async () => {},
        config: { ...small, commitsPerSession: 0 },
      }),
    ).rejects.toThrow('Nothing to measure');
  });
  test('the default is at least 20 sessions and 200 commits, with a pause like a real rest', () => {
    expect(DEFAULT_CONFIG.sessions).toBeGreaterThanOrEqual(20);
    expect(DEFAULT_CONFIG.sessions * DEFAULT_CONFIG.commitsPerSession).toBeGreaterThanOrEqual(200);
    expect(DEFAULT_CONFIG.pauseMs).toBeGreaterThan(1000);
  });
  test('the clock brackets only the commit, not the wait between commits', async () => {
    let t = 0;
    const disk: Disk = { saved: null, writes: 0 };
    const result = await runCommitBenchmark({
      ownerId: owner,
      cache: diskCache(disk),
      uuid: counter(),
      clock: () => t,
      wait: async (ms) => {
        t += ms;
      },
      config: { ...small, pauseMs: 1100 },
    });
    expect(result.samples.every((s) => s.ms === 0)).toBe(true);
  });
});

describe('the log lines the script reads', () => {
  test('meta, samples in groups of 20 and done, with every sample present', async () => {
    const result = await harness({ ...small, sessions: 5, commitsPerSession: 5 }).run();
    const lines = reportLines(result);
    expect(lines[0]).toMatch(new RegExp(`^${REPORT_TAG} meta \\{`));
    expect(lines.at(-1)).toBe(`${REPORT_TAG} done`);
    const rows = lines
      .filter((l) => l.startsWith(`${REPORT_TAG} samples `))
      .flatMap((l) => JSON.parse(l.slice(`${REPORT_TAG} samples `.length)) as number[][]);
    expect(rows).toHaveLength(25);
    expect(rows[0]).toEqual([1, 1, 3]);
    expect(lines.every((l) => l.length < 3000)).toBe(true);
    expect(JSON.parse((lines[0] ?? '').slice(`${REPORT_TAG} meta `.length)).count).toBe(25);
  });
  test('a failure is one error line', () => {
    expect(reportLines(null, new Error('boom'))).toEqual([`${REPORT_TAG} error "Error: boom"`]);
  });
});
