import type { BenchmarkResult } from './commit-benchmark';

export const REPORT_TAG = 'FITLOG_MB3_COMMIT_BENCHMARK';
const PER_LINE = 20;

/**
 * The log lines a benchmark run prints, short enough for logcat: one `meta` line, one `samples` line per 20
 * commits and a closing `done` line (or one `error` line). scripts/perf/commit-p95-lib.mjs parses exactly this.
 */
export function reportLines(result: BenchmarkResult | null, error?: unknown): string[] {
  if (!result) return [`${REPORT_TAG} error ${JSON.stringify(String(error))}`];
  const { samples, ...meta } = result;
  const lines = [`${REPORT_TAG} meta ${JSON.stringify({ ...meta, count: samples.length })}`];
  for (let i = 0; i < samples.length; i += PER_LINE) {
    const chunk = samples.slice(i, i + PER_LINE).map((s) => [s.session, s.index, s.ms]);
    lines.push(`${REPORT_TAG} samples ${JSON.stringify(chunk)}`);
  }
  lines.push(`${REPORT_TAG} done`);
  return lines;
}
