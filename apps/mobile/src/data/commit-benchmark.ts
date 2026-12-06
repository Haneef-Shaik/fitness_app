import type { LocalCache, Profile } from './types';
import { createMemberStore, type MemberTransport } from './member-store';
import { REALISTIC_HISTORY, seedMemberData, type HistorySize } from './commit-benchmark-seed';

/**
 * The MB-3 durable-commit measurement (box 4): how long `logSet` takes to resolve, which is the time to the durable
 * acknowledgement, because the store resolves only after the cache write has finished. The real store and the real
 * cache run over a heavy seeded history, offline, so every commit stays in the outbox like a gym with no signal.
 * Procedure and the commands for a device: docs/evidence/MB-3/commit-p95-procedure.md.
 */
export interface BenchmarkConfig {
  sessions: number;
  commitsPerSession: number;
  /** Wait between commits, like the rest between real sets; keeps the double-tap guard and thermal throttling honest. */
  pauseMs: number;
  history: HistorySize;
}
export const DEFAULT_CONFIG: BenchmarkConfig = {
  sessions: 20,
  commitsPerSession: 10,
  pauseMs: 1100,
  history: REALISTIC_HISTORY,
};

export interface CommitSample {
  session: number;
  index: number;
  ms: number;
}
export interface BenchmarkResult {
  config: BenchmarkConfig;
  samples: CommitSample[];
  /** Size in bytes of the member's data as the cache stores it, at the start and at the end. */
  cacheBytes: { start: number; end: number };
  /** Set commits found in the durable outbox after the run. Must equal the sample count. */
  durableCommits: number;
  startedAt: string;
}

export interface BenchmarkDeps {
  ownerId: string;
  cache: LocalCache;
  uuid: () => string;
  /** High-resolution milliseconds, `performance.now`. */
  clock: () => number;
  wait: (ms: number) => Promise<void>;
  config?: BenchmarkConfig;
}

/** Nearest-rank percentile: the smallest sample with at least `p` percent of the samples at or below it. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) throw new Error('No samples');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

export function summarize(samples: CommitSample[]) {
  const ms = samples.map((s) => s.ms);
  return {
    count: ms.length,
    sessions: new Set(samples.map((s) => s.session)).size,
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    p99: percentile(ms, 99),
    max: Math.max(...ms),
    mean: ms.reduce((a, b) => a + b, 0) / ms.length,
  };
}

const offline: MemberTransport = {
  load: () => Promise.reject(new Error('Network request failed')),
  send: () => Promise.reject(new Error('Network request failed')),
};

const benchmarkProfile = (id: string): Profile => ({
  id,
  displayName: 'Benchmark',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 4,
});

export async function runCommitBenchmark(deps: BenchmarkDeps): Promise<BenchmarkResult> {
  const config = deps.config ?? DEFAULT_CONFIG;
  if (config.sessions < 1 || config.commitsPerSession < 1) throw new Error('Nothing to measure');
  const seeded = seedMemberData(deps.ownerId, config.history);
  await deps.cache.write(seeded, [], {});
  const start = JSON.stringify({ data: seeded, operations: [], drafts: {} }).length;
  const store = createMemberStore(benchmarkProfile(deps.ownerId), deps.cache, offline, deps.uuid);
  await store.initialize();
  const programme = seeded.programmes[0];
  const samples: CommitSample[] = [];
  const startedAt = new Date().toISOString();
  try {
    for (let s = 0; s < config.sessions; s++) {
      const day = programme?.days[s % (programme?.days.length ?? 1)];
      const workoutId = await store.startWorkout(day?.name ?? 'Benchmark', day, programme);
      const session = store.getSnapshot().data.sessions.find((x) => x.id === workoutId);
      const instances = session?.instances ?? [];
      if (instances.length === 0) throw new Error('The benchmark workout has no exercises');
      for (let c = 0; c < config.commitsPerSession; c++) {
        const instance = instances[c % instances.length];
        const before = store.getSnapshot().operations.length;
        // Different values every time, so the double-tap guard never swallows a commit.
        const began = deps.clock();
        await store.logSet(
          workoutId,
          {
            instanceId: instance?.id ?? '',
            reps: 5 + (c % 6),
            loadKg: 40 + c * 2.5 + s,
            durationSeconds: null,
            distanceMetres: null,
            rpe: null,
            rir: null,
            type: 'working',
            notes: '',
          },
          90,
        );
        const ms = deps.clock() - began;
        if (store.getSnapshot().operations.length !== before + 1)
          throw new Error('A commit was not queued, so its time is not a commit time');
        samples.push({ session: s + 1, index: c + 1, ms });
        await deps.wait(config.pauseMs);
      }
      await store.finishWorkout(workoutId);
    }
    const stored = await deps.cache.read();
    return {
      config,
      samples,
      cacheBytes: { start, end: JSON.stringify(stored).length },
      durableCommits: stored?.operations.filter((o) => o.kind === 'set.commit').length ?? 0,
      startedAt,
    };
  } finally {
    await store.close();
  }
}
