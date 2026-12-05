import { useEffect, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { AppText, Screen } from '@/ui';
import { openCache } from './cache';
import { runCommitBenchmark, summarize } from './commit-benchmark';
import { reportLines } from './commit-benchmark-report';

/** Benchmark builds only (`EXPO_PUBLIC_COMMIT_BENCHMARK=1`). A synthetic account; nothing here reaches a server. */
const BENCHMARK_OWNER = '00000000-0000-4000-8000-0000000000b3';

export function CommitBenchmarkScreen() {
  const [line, setLine] = useState('');
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const cache = await openCache(BENCHMARK_OWNER);
        const result = await runCommitBenchmark({
          ownerId: BENCHMARK_OWNER,
          cache,
          uuid: Crypto.randomUUID,
          clock: () => performance.now(),
          wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        });
        // The script reads these lines from logcat; the raw samples let it recompute every figure itself.
        for (const out of reportLines(result)) console.info(out);
        if (active) setLine(JSON.stringify(summarize(result.samples)));
      } catch (error) {
        console.info(reportLines(null, error)[0]);
        if (active) setLine(String(error));
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  return (
    <Screen>
      <AppText>{line}</AppText>
    </Screen>
  );
}
